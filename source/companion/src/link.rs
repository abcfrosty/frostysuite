//! Phone remote and watch together.
//!
//! Two sides. The routes here are for our own app on this PC and sit behind guard.rs. The door is a second
//! listener on the home network: it only exists while the person has one of the two switched on, needs the
//! random code from the link, and understands nothing but the requests in wire.rs.
//! For friends elsewhere there is a third listener, on this PC only, that Cloudflare's program (tunnel.rs) leads to.
//! Only friends get in there: no phone, and never the picture, which their free service doesn't allow.
pub mod net;
mod tunnel;
pub mod wire;

use crate::guard;
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Request, State,
    },
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Extension, Json, Router,
};
use hyper_util::{rt::{TokioIo, TokioTimer}, service::TowerToHyperService};
use net::Kind;
use qrcodegen::{QrCode, QrCodeEcc};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, VecDeque},
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::{Arc, LazyLock, Mutex, MutexGuard, OnceLock},
    time::{Duration, Instant},
};
use tokio::{
    net::TcpListener,
    sync::{broadcast, OwnedSemaphorePermit, Semaphore},
    task::{JoinHandle, JoinSet},
    time::timeout,
};
use tunnel::Tunnel;
use wire::{Answer, Ask, Code, FromApp, Hello, Pace, Role, Tries};

/// Where our own app runs. A friend's copy connects from there, straight from their browser.
const APPS: [&str; 6] = [
    "http://127.0.0.1:4795", "http://localhost:4795",
    "http://127.0.0.1:8097", "http://localhost:8097",
    "http://127.0.0.1:8099", "http://localhost:8099",
];
const MAX_CONNECTIONS: usize = 48;
/// Strangers can knock at the address on the internet. That must not use up the places at home.
const MAX_FROM_ANYWHERE: usize = 32;
const MAX_PHONES: usize = 6;
const MAX_FRIENDS: usize = 12;
/// So many chat messages stay in memory for people who join late. They are never written to disk.
const KEPT_CHATS: usize = 50;
/// The person at this PC, among the ids of the guests.
const HOST: u64 = 0;
/// What a newer app may use. An older one doesn't look at it.
const CAN: [&str; 2] = ["chat", "point"];
const HELLO_TIME: Duration = Duration::from_secs(5);
/// Pages say something every few seconds. A browser in the background may take a minute.
const SILENT_TIME: Duration = Duration::from_secs(90);
const SEND_TIME: Duration = Duration::from_secs(5);
/// The door closes by itself when the app is gone this long, or nothing has played for hours.
const APP_GONE: Duration = Duration::from_secs(60);
const NOTHING_PLAYED: Duration = Duration::from_secs(3 * 60 * 60);

static STARTED: LazyLock<Instant> = LazyLock::new(Instant::now);

fn now_ms() -> f64 { STARTED.elapsed().as_secs_f64() * 1000.0 }

#[derive(Clone, Copy, PartialEq, Debug)]
enum To { App, Phones, Friends, Party }

#[derive(Clone)]
enum Event {
    Say(To, Arc<str>),
    /// This kind of guest has to leave.
    Leave(Role),
    /// A newer tab of the app took over.
    NewApp(u64),
}

/// `color` is a small number, the same on every screen. 0 is the host.
struct Person { role: Role, name: String, color: u8, busy: bool }

/// Everything that exists only while the door is open.
struct Open {
    addresses: Vec<(Kind, SocketAddr)>,
    app: String,
    phone: Option<Code>,
    friend: Option<Code>,
    tries: Tries,
    people: BTreeMap<u64, Person>,
    chats: VecDeque<Value>,
    chat_count: u64,
    chat_pace: Pace,
    phone_view: Arc<str>,
    friend_view: Arc<str>,
    app_seen: Instant,
    played: Instant,
    tasks: Vec<JoinHandle<()>>,
    anywhere: Option<Anywhere>,
}

/// The way in through Cloudflare.
struct Anywhere { tunnel: Tunnel, listening: JoinHandle<()> }

impl Drop for Anywhere {
    fn drop(&mut self) { self.listening.abort(); }
}

impl Open {
    fn name(&self, id: u64) -> Option<(&str, u8)> {
        if id == HOST { return Some(("Host", 0)); }
        self.people.get(&id).map(|person| (person.name.as_str(), person.color))
    }

    /// The first color nobody has yet.
    fn free_color(&self) -> u8 {
        (1..=u8::MAX).find(|color| self.people.values().all(|person| person.color != *color)).unwrap_or(1)
    }

    /// A moment later, so the goodbye still gets through.
    fn close_anywhere(&mut self) {
        if let Some(anywhere) = self.anywhere.take() {
            tokio::spawn(async move { tokio::time::sleep(Duration::from_secs(1)).await; drop(anywhere); });
        }
    }

    fn chats(&self) -> Value { json!({ "t": "chats", "list": self.chats }) }
}

impl Drop for Open {
    fn drop(&mut self) { self.tasks.iter().for_each(|task| task.abort()); }
}

#[derive(Default)]
struct Inner { open: Option<Open>, app: Option<u64>, last_id: u64 }

/// Pointers have their own line: there are many of them, and losing one doesn't matter. In the other line a lost
/// message would.
struct Link { inner: Mutex<Inner>, events: broadcast::Sender<Event>, points: broadcast::Sender<(u64, Arc<str>)>, connections: Arc<Semaphore> }

type Shared = Arc<Link>;

impl Link {
    fn new() -> Shared {
        Arc::new(Self { inner: Mutex::default(), events: broadcast::channel(128).0, points: broadcast::channel(64).0, connections: Arc::new(Semaphore::new(MAX_CONNECTIONS)) })
    }

    fn lock(&self) -> MutexGuard<'_, Inner> { self.inner.lock().unwrap_or_else(|error| error.into_inner()) }

    fn say(&self, to: To, value: &Value) { let _ = self.events.send(Event::Say(to, value.to_string().into())); }

    fn leave(&self, role: Role) { let _ = self.events.send(Event::Leave(role)); }

    fn tell_people(&self, inner: &Inner) {
        let Some(open) = &inner.open else { return };
        let friends: Vec<Value> = open.people.iter().filter(|(_, person)| person.role == Role::Friend)
            .map(|(id, person)| json!({ "id": id, "name": person.name, "color": person.color, "busy": person.busy })).collect();
        let phones = open.people.values().filter(|person| person.role == Role::Phone).count();
        self.say(To::App, &json!({ "t": "people", "friends": friends, "phones": phones }));
        self.say(To::Friends, &json!({ "t": "people", "friends": friends }));
    }

    fn chat(&self, open: &mut Open, id: u64, text: &str) {
        let Some(text) = wire::clean_chat(text) else { return };
        if id != HOST && !open.chat_pace.allow(Instant::now()) { return; }
        let Some((name, color)) = open.name(id) else { return };
        let chat = json!({ "t": "chat", "n": open.chat_count + 1, "id": id, "name": name, "color": color, "text": text });
        self.say(To::Party, &chat);
        open.chat_count += 1;
        if open.chats.len() == KEPT_CHATS { open.chats.pop_front(); }
        open.chats.push_back(chat);
    }

    fn point(&self, open: &Open, id: u64, place: Option<(f64, f64)>) {
        let Some((name, color)) = open.name(id) else { return };
        let point = match place {
            Some((x, y)) => json!({ "t": "point", "id": id, "name": name, "color": color, "x": x, "y": y }),
            None => json!({ "t": "away", "id": id }),
        };
        let _ = self.points.send((id, point.to_string().into()));
    }

    fn close(&self, inner: &mut Inner, why: &str) {
        let Some(mut open) = inner.open.take() else { return };
        open.close_anywhere();
        self.leave(Role::Phone);
        self.leave(Role::Friend);
        self.say(To::App, &json!({ "t": "closed", "why": why }));
    }
}

fn nothing() -> Arc<str> { r#"{"t":"nothing"}"#.into() }

// The side for our own app.

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum What { Phone, Together }

#[derive(Deserialize)]
struct Switch { what: What }

static LINK: LazyLock<Shared> = LazyLock::new(Link::new);

/// The address of the remote for a phone that is known already (phone.rs). Opens the door if it is closed.
pub fn remote(ip: IpAddr) -> Result<String, String> {
    let link = &*LINK;
    let mut inner = link.lock();
    if inner.open.is_none() { inner.open = Some(open_door(link, APPS[0])?); }
    let open = inner.open.as_mut().ok_or("The remote is not there.")?;
    if open.phone.is_none() { open.phone = Some(Code::new()?); }
    let address = open.addresses.iter().map(|(_, address)| address).find(|address| address.ip() == ip).ok_or("The remote is not on this network.")?;
    Ok(format!("http://{address}/#{}", open.phone.as_ref().map(Code::text).unwrap_or_default()))
}

pub fn routes() -> Router {
    Router::new()
        .route("/status", get(|State(link): State<Shared>| async move { Json(status(&link.lock())) }))
        .route("/start", post(start))
        .route("/stop", post(stop))
        .route("/anywhere", post(anywhere))
        .route("/app", get(app_socket))
        .with_state(LINK.clone())
}

/// The square picture as one SVG path, so the app draws it itself.
pub fn qr(text: &str) -> Value {
    let Ok(code) = QrCode::encode_text(text, QrCodeEcc::Medium) else { return Value::Null };
    let mut path = String::new();
    for y in 0..code.size() {
        for x in 0..code.size() {
            if code.get_module(x, y) { path += &format!("M{x} {y}h1v1h-1z"); }
        }
    }
    json!({ "size": code.size(), "path": path })
}

fn links(open: &Open, code: &Option<Code>) -> Value {
    let Some(code) = code.as_ref().map(Code::text) else { return Value::Null };
    let links: Vec<Value> = open.addresses.iter().map(|(kind, address)| {
        let url = format!("http://{address}/#{code}");
        json!({ "kind": match kind { Kind::Home => "home", Kind::Private => "private" }, "address": address.to_string(), "qr": qr(&url), "url": url })
    }).collect();
    json!({ "code": code, "links": links })
}

/// The same for friends, with the address on the internet when there is one.
fn friend_links(open: &Open) -> Value {
    let mut door = links(open, &open.friend);
    // Only looks with get_mut: writing door["links"] would put an empty list into a door that is not there.
    if let (Some(anywhere), Some(code), Some(list)) = (&open.anywhere, &open.friend, door.get_mut("links").and_then(Value::as_array_mut)) {
        let url = format!("https://{}/#{}", anywhere.tunnel.host, code.text());
        list.push(json!({ "kind": "anywhere", "address": anywhere.tunnel.host, "qr": qr(&url), "url": url }));
    }
    door
}

fn status(inner: &Inner) -> Value {
    let door = |links: fn(&Open) -> Value| inner.open.as_ref().map_or(Value::Null, links);
    // Whether a window of the app is connected, so a second one does not take over by just looking.
    json!({ "can": CAN, "anywhere": tunnel::available(), "app": inner.app.is_some(), "phone": door(|open| links(open, &open.phone)), "together": door(friend_links) })
}

async fn start(State(link): State<Shared>, headers: HeaderMap, Json(Switch { what }): Json<Switch>) -> Result<Json<Value>, (StatusCode, String)> {
    let failed = |text: String| (StatusCode::INTERNAL_SERVER_ERROR, text);
    let code = Code::new().map_err(failed)?;
    let app = headers.get(header::ORIGIN).and_then(|origin| origin.to_str().ok()).filter(|origin| APPS.contains(origin)).unwrap_or(APPS[0]);
    let mut inner = link.lock();
    let open = match inner.open.take() {
        Some(open) => open,
        None => open_door(&link, app).map_err(failed)?,
    };
    let open = inner.open.insert(open);
    let (role, place) = match what { What::Phone => (Role::Phone, &mut open.phone), What::Together => (Role::Friend, &mut open.friend) };
    // Starting again makes the old link worthless.
    if place.replace(code).is_some() { link.leave(role); }
    // Whoever comes with the new link has no business with what was said before.
    if role == Role::Friend { open.chats.clear(); }
    Ok(Json(status(&inner)))
}

async fn stop(State(link): State<Shared>, Json(Switch { what }): Json<Switch>) -> Json<Value> {
    let mut inner = link.lock();
    if let Some(open) = inner.open.as_mut() {
        let (role, place) = match what { What::Phone => (Role::Phone, &mut open.phone), What::Together => (Role::Friend, &mut open.friend) };
        *place = None;
        link.leave(role);
        if role == Role::Friend {
            open.chats.clear();
            open.close_anywhere();
        }
        if open.phone.is_none() && open.friend.is_none() { link.close(&mut inner, "stopped"); }
    }
    Json(status(&inner))
}

/// Asks Cloudflare for an address and offers it as one more link. Only when the person wants it.
async fn anywhere(State(link): State<Shared>) -> Result<Json<Value>, (StatusCode, String)> {
    let failed = |text: String| (StatusCode::INTERNAL_SERVER_ERROR, text);
    let ended = || failed("Watch together was ended in the meantime.".into());
    let friend = |inner: &Inner| inner.open.as_ref().and_then(|open| open.friend.as_ref()).map(Code::text);
    let code = {
        let inner = link.lock();
        if inner.open.as_ref().is_some_and(|open| open.anywhere.is_some()) { return Ok(Json(status(&inner))); }
        friend(&inner).ok_or_else(ended)?
    };
    let listener = listen(Ipv4Addr::LOCALHOST, 0).map_err(|error| failed(error.to_string()))?;
    let port = listener.local_addr().map_err(|error| failed(error.to_string()))?.port();
    // Nobody gets in before the address is known.
    let host = Arc::new(OnceLock::new());
    let listening = tokio::spawn(serve(listener, anywhere_routes(link.clone(), host.clone()), Arc::new(Semaphore::new(MAX_FROM_ANYWHERE))));
    let (tunnel, mut lines) = match tunnel::open(port).await {
        Ok(opened) => opened,
        Err(error) => { listening.abort(); return Err(failed(error)); }
    };
    let name = tunnel.host.clone();
    let _ = host.set(name.clone());
    let anywhere = Anywhere { tunnel, listening };
    let answer = {
        let mut inner = link.lock();
        if friend(&inner).as_ref() != Some(&code) { return Err(ended()); }
        let open = inner.open.as_mut().ok_or_else(ended)?;
        // Pressed twice: the first one stays.
        if open.anywhere.is_none() { open.anywhere = Some(anywhere); }
        status(&inner)
    };
    tokio::spawn(async move {
        while let Ok(Some(_)) = lines.next_line().await {}
        // The program has ended. When it was not us, the link is worthless and the app should know.
        let mut inner = link.lock();
        let Some(open) = inner.open.as_mut() else { return };
        if open.anywhere.as_ref().is_some_and(|anywhere| anywhere.tunnel.host == name) {
            open.anywhere = None;
            link.say(To::App, &json!({ "t": "doors" }));
        }
    });
    Ok(Json(answer))
}

async fn app_socket(State(link): State<Shared>, socket: WebSocketUpgrade) -> Response {
    socket.max_message_size(16 * 1024).on_upgrade(|socket| run_app(link, socket))
}

async fn run_app(link: Shared, mut socket: WebSocket) {
    let mut events = link.events.subscribe();
    let mut points = link.points.subscribe();
    let (id, chats) = {
        let mut inner = link.lock();
        inner.last_id += 1;
        let id = inner.last_id;
        inner.app = Some(id);
        let _ = link.events.send(Event::NewApp(id));
        link.tell_people(&inner);
        (id, inner.open.as_ref().map(|open| open.chats().to_string()))
    };
    // After a reload the app has forgotten what was said.
    if let Some(chats) = chats { send(&mut socket, &chats).await; }
    loop {
        tokio::select! {
            event = events.recv() => match event {
                Ok(Event::Say(To::App | To::Party, text)) => if !send(&mut socket, &text).await { break },
                Ok(Event::NewApp(newer)) if newer > id => { send(&mut socket, r#"{"t":"replaced"}"#).await; break }
                Err(broadcast::error::RecvError::Closed) => break,
                _ => {}
            },
            point = points.recv() => if let Ok((from, text)) = point { if from != HOST && !send(&mut socket, &text).await { break } },
            message = socket.recv() => match message {
                Some(Ok(Message::Text(text))) => if let Ok(message) = serde_json::from_str(&text) { from_app(&link, message) },
                Some(Ok(Message::Close(_)) | Err(_)) | None => break,
                _ => {}
            },
        }
    }
    let mut inner = link.lock();
    if inner.app != Some(id) { return; }
    inner.app = None;
    if let Some(open) = inner.open.as_mut() {
        open.app_seen = Instant::now();
        show(&link, open, nothing(), nothing());
    }
}

fn show(link: &Link, open: &mut Open, phone: Arc<str>, friend: Arc<str>) {
    (open.phone_view, open.friend_view) = (phone.clone(), friend.clone());
    let _ = link.events.send(Event::Say(To::Phones, phone));
    let _ = link.events.send(Event::Say(To::Friends, friend));
}

fn from_app(link: &Link, message: FromApp) {
    let mut inner = link.lock();
    let Some(open) = inner.open.as_mut() else { return };
    match message {
        FromApp::React { e } => if e < wire::REACTIONS { link.say(To::Friends, &json!({ "t": "react", "name": "Host", "e": e })) },
        FromApp::Chat { text } => if open.friend.is_some() { link.chat(open, HOST, &text) },
        FromApp::Point { x, y } => if wire::on_picture(x, y) { link.point(open, HOST, Some((x, y))) },
        FromApp::Away => link.point(open, HOST, None),
        FromApp::Did { id, what } => if let Some((name, _)) = open.name(id) {
            link.say(To::Friends, &json!({ "t": "did", "id": id, "name": name, "what": what }));
        },
        FromApp::Nothing => show(link, open, nothing(), nothing()),
        FromApp::State(playing) => {
            if !playing.paused { open.played = Instant::now(); }
            let (phone, friend) = wire::views(*playing, now_ms());
            show(link, open, phone.to_string().into(), friend.to_string().into());
        }
    }
}

async fn send(socket: &mut WebSocket, text: &str) -> bool {
    matches!(timeout(SEND_TIME, socket.send(Message::text(text))).await, Ok(Ok(())))
}

// The side for the network.

fn listen(ip: Ipv4Addr, port: u16) -> std::io::Result<TcpListener> {
    let listener = std::net::TcpListener::bind((ip, port))?;
    listener.set_nonblocking(true)?;
    TcpListener::from_std(listener)
}

fn open_door(link: &Shared, app: &str) -> Result<Open, String> {
    let mut addresses = Vec::new();
    let mut tasks = Vec::new();
    for (kind, ip) in net::addresses() {
        let Some((listener, address)) = (1..=10).find_map(|step| {
            let listener = listen(ip, guard::port() + step).ok()?;
            let address = listener.local_addr().ok()?;
            Some((listener, address))
        }) else { continue };
        addresses.push((kind, address));
        tasks.push(tokio::spawn(answer(listener, address, link.clone())));
    }
    if addresses.is_empty() { return Err("This PC is not on a home network right now. Connect it to your router first.".into()); }
    tasks.push(tokio::spawn(watch(link.clone())));
    let now = Instant::now();
    Ok(Open {
        addresses, app: app.into(), phone: None, friend: None, tries: Tries::default(), people: BTreeMap::new(),
        chats: VecDeque::new(), chat_count: 0, chat_pace: Pace::whole_chat(now),
        phone_view: nothing(), friend_view: nothing(), app_seen: now, played: now, tasks, anywhere: None,
    })
}

/// Runs only while the door is open.
async fn watch(link: Shared) {
    loop {
        tokio::time::sleep(Duration::from_secs(15)).await;
        let mut inner = link.lock();
        let gone = inner.app.is_none();
        let Some(open) = &inner.open else { return };
        if gone && open.app_seen.elapsed() > APP_GONE { return link.close(&mut inner, "gone"); }
        if open.played.elapsed() > NOTHING_PLAYED { return link.close(&mut inner, "idle"); }
    }
}

/// Answers one address. Stopping this task also cuts every page request that is still running.
async fn answer(listener: TcpListener, address: SocketAddr, link: Shared) {
    serve(listener, network_routes(link.clone(), address), link.connections.clone()).await;
}

pub async fn serve(listener: TcpListener, pages: Router, connections: Arc<Semaphore>) {
    let mut running = JoinSet::new();
    loop {
        while running.try_join_next().is_some() {}
        let Ok(place) = connections.clone().acquire_owned().await else { return };
        let Ok((stream, from)) = listener.accept().await else {
            tokio::time::sleep(Duration::from_millis(200)).await;
            continue;
        };
        let _ = stream.set_nodelay(true);
        // The place stays taken until the last part of this connection is done, the socket included.
        let place = Arc::new(place);
        let service = TowerToHyperService::new(pages.clone().layer(Extension(from)).layer(Extension(place.clone())));
        running.spawn(async move {
            let _ = hyper::server::conn::http1::Builder::new()
                .timer(TokioTimer::new())
                // Also how long an idle line stays open. Each film piece on a new one would start slowly again.
                .header_read_timeout(Duration::from_secs(20))
                .max_buf_size(16 * 1024)
                .keep_alive(true)
                .serve_connection(TokioIo::new(stream), service)
                .with_upgrades()
                .await;
            drop(place);
        });
    }
}

fn page(kind: &'static str, text: &'static str) -> Response { ([(header::CONTENT_TYPE, kind)], text).into_response() }

fn network_routes(link: Shared, address: SocketAddr) -> Router {
    Router::new()
        .route("/", get(|| async { page("text/html; charset=utf-8", include_str!("link/page.html")) }))
        .route("/page.css", get(|| async { page("text/css; charset=utf-8", include_str!("link/page.css")) }))
        .route("/page.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("link/page.js")) }))
        .route("/socket", get(guest_socket))
        .layer(middleware::from_fn_with_state(address, network_guard))
        .with_state(link)
}

/// What friends reach through Cloudflare. Spelled out here, so nothing added at home ever shows up on the internet.
fn anywhere_routes(link: Shared, host: Arc<OnceLock<String>>) -> Router {
    Router::new()
        .route("/", get(|| async { page("text/html; charset=utf-8", include_str!("link/page.html")) }))
        .route("/page.css", get(|| async { page("text/css; charset=utf-8", include_str!("link/page.css")) }))
        .route("/page.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("link/page.js")) }))
        .route("/socket", get(anywhere_socket))
        .layer(middleware::from_fn_with_state(host, anywhere_guard))
        .with_state(link)
}

async fn anywhere_guard(State(host): State<Arc<OnceLock<String>>>, request: Request, next: Next) -> Response {
    let Some(host) = host.get() else { return StatusCode::FORBIDDEN.into_response() };
    if !allowed("https", host, request.uri().path(), request.headers()) { return StatusCode::FORBIDDEN.into_response(); }
    with_rules(next.run(request).await, &format!("wss://{host}"))
}

/// Everybody comes from this PC here, so the real sender is the one Cloudflare names. It replaces whatever a guest
/// writes there, and nobody else leads to this listener.
fn sender(headers: &HeaderMap) -> Option<IpAddr> {
    let mut named = headers.get_all("cf-connecting-ip").iter();
    let ip = named.next()?.to_str().ok()?.parse().ok()?;
    named.next().is_none().then_some(ip)
}

async fn anywhere_socket(State(link): State<Shared>, Extension(place): Extension<Arc<OwnedSemaphorePermit>>, headers: HeaderMap, socket: WebSocketUpgrade) -> Response {
    let Some(ip) = sender(&headers) else { return StatusCode::FORBIDDEN.into_response() };
    guest_upgrade(link, Sender { ip, home: false }, place, socket)
}

/// Our own page may come in, and for the socket also our app on a friend's PC. No website.
fn network_allowed(address: &str, path: &str, headers: &HeaderMap) -> bool { allowed("http", address, path, headers) }

fn allowed(scheme: &str, address: &str, path: &str, headers: &HeaderMap) -> bool {
    let text = |name| headers.get(name).and_then(|value: &HeaderValue| value.to_str().ok());
    if text(header::HOST) != Some(address) { return false; }
    match text(header::ORIGIN) {
        Some(origin) => origin.strip_prefix(scheme).and_then(|rest| rest.strip_prefix("://")) == Some(address) || (path == "/socket" && APPS.contains(&origin)),
        // Browsers always name themselves when they open a socket.
        None => path != "/socket",
    }
}

async fn network_guard(State(address): State<SocketAddr>, request: Request, next: Next) -> Response {
    let address = address.to_string();
    if !network_allowed(&address, request.uri().path(), request.headers()) { return StatusCode::FORBIDDEN.into_response(); }
    with_rules(next.run(request).await, &format!("ws://{address}"))
}

fn with_rules(mut response: Response, socket: &str) -> Response {
    let rules = format!("default-src 'none'; script-src 'self'; style-src 'self'; img-src https://images.metahub.space https://live.metahub.space; connect-src {socket}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    for (name, value) in [("content-security-policy", rules.as_str()), ("x-content-type-options", "nosniff"), ("referrer-policy", "no-referrer"), ("cache-control", "no-store")] {
        if let Ok(value) = value.parse() { response.headers_mut().insert(name, value); }
    }
    response
}

async fn guest_socket(State(link): State<Shared>, Extension(from): Extension<SocketAddr>, Extension(place): Extension<Arc<OwnedSemaphorePermit>>, socket: WebSocketUpgrade) -> Response {
    guest_upgrade(link, Sender { ip: from.ip(), home: true }, place, socket)
}

/// Who knocks, and whether at the door at home or at the one on the internet.
#[derive(Clone, Copy)]
struct Sender { ip: IpAddr, home: bool }

fn guest_upgrade(link: Shared, from: Sender, place: Arc<OwnedSemaphorePermit>, socket: WebSocketUpgrade) -> Response {
    socket.max_message_size(wire::MAX_MESSAGE).max_frame_size(wire::MAX_MESSAGE).on_upgrade(move |socket| async move {
        run_guest(link, socket, from).await;
        drop(place);
    })
}

struct Guest { id: u64, role: Role, view: Arc<str>, app: String, chats: String }

/// Checks the code. The error is what the guest's page gets to know.
fn let_in(link: &Link, from: Sender, hello: &Hello) -> Result<Guest, &'static str> {
    let mut inner = link.lock();
    inner.last_id += 1;
    let id = inner.last_id;
    let Some(open) = inner.open.as_mut() else { return Err("off") };
    // From elsewhere the code for a phone counts as wrong.
    let phone = open.phone.as_ref().filter(|_| from.home);
    match open.tries.check(wire::device(from.ip), Instant::now(), &hello.code, phone, open.friend.as_ref()) {
        Answer::In(role) => {
            let most = if role == Role::Phone { MAX_PHONES } else { MAX_FRIENDS };
            if open.people.values().filter(|person| person.role == role).count() >= most { return Err("full"); }
            let color = if role == Role::Friend { open.free_color() } else { 0 };
            open.people.insert(id, Person { role, name: wire::clean_name(&hello.name), color, busy: false });
            let view = if role == Role::Phone { &open.phone_view } else { &open.friend_view }.clone();
            let (app, chats) = (open.app.clone(), open.chats().to_string());
            link.tell_people(&inner);
            Ok(Guest { id, role, view, app, chats })
        }
        Answer::Wrong => Err("wrong"),
        Answer::Wait => Err("wait"),
        Answer::CloseAll => { link.close(&mut inner, "guessing"); Err("off") }
    }
}

async fn run_guest(link: Shared, mut socket: WebSocket, from: Sender) {
    let Ok(Some(Ok(Message::Text(text)))) = timeout(HELLO_TIME, socket.recv()).await else { return };
    let Some(hello) = wire::read_hello(&text) else { return };
    // Listening starts first, so nothing that happens in between is missed.
    let mut events = link.events.subscribe();
    let mut points = link.points.subscribe();
    let guest = match let_in(&link, from, &hello) {
        Ok(guest) => guest,
        Err(why) => { send(&mut socket, &json!({ "t": "no", "why": why }).to_string()).await; return }
    };
    let hi = match guest.role {
        Role::Phone => json!({ "t": "hi", "role": "phone" }),
        Role::Friend => json!({ "t": "hi", "role": "friend", "app": guest.app, "id": guest.id, "can": CAN }),
    };
    if send(&mut socket, &hi.to_string()).await && send(&mut socket, &guest.view).await && (guest.role != Role::Friend || send(&mut socket, &guest.chats).await) {
        guest_loop(&link, &mut socket, &mut events, &mut points, &guest).await;
    }
    let mut inner = link.lock();
    if inner.open.as_mut().is_some_and(|open| open.people.remove(&guest.id).is_some()) { link.tell_people(&inner); }
}

async fn guest_loop(link: &Shared, socket: &mut WebSocket, events: &mut broadcast::Receiver<Event>, points: &mut broadcast::Receiver<(u64, Arc<str>)>, guest: &Guest) {
    let now = Instant::now();
    let (mut pace, mut pointer_pace, mut chat_pace) = (Pace::new(now), Pace::pointer(now), Pace::chat(now));
    let mut heard = tokio::time::Instant::now();
    loop {
        tokio::select! {
            event = events.recv() => match event {
                Ok(Event::Say(to, text)) => {
                    let mine = match guest.role { Role::Phone => to == To::Phones, Role::Friend => matches!(to, To::Friends | To::Party) };
                    if mine && !send(socket, &text).await { return; }
                }
                Ok(Event::Leave(role)) if role == guest.role => { send(socket, r#"{"t":"no","why":"off"}"#).await; return }
                // Too slow to keep up, so something was missed, maybe that this guest has to leave. Coming back brings
                // everything up to date and looks at the code again.
                Err(_) => return,
                _ => {}
            },
            point = points.recv(), if guest.role == Role::Friend => if let Ok((from, text)) = point { if from != guest.id && !send(socket, &text).await { return } },
            message = socket.recv() => {
                heard = tokio::time::Instant::now();
                let now = Instant::now();
                let text = match message {
                    Some(Ok(Message::Text(text))) => text,
                    Some(Ok(Message::Ping(_) | Message::Pong(_))) => if pace.allow(now) { continue } else { return },
                    _ => return,
                };
                // Our own pages never send anything else, so whoever does has no business here.
                let Some(ask) = wire::read_ask(guest.role, &text) else { return };
                let pointing = matches!(ask, Ask::Point { .. } | Ask::Away {});
                if !(if pointing { &mut pointer_pace } else { &mut pace }).allow(now) { return; }
                match ask {
                    Ask::Ping { c } => if !send(socket, &json!({ "t": "pong", "c": c, "s": now_ms() }).to_string()).await { return },
                    // Writing too much only loses the text. The app waits by itself before it comes to that.
                    Ask::Chat { .. } if !chat_pace.allow(now) => {}
                    ask => from_guest(link, guest.id, ask),
                }
            }
            _ = tokio::time::sleep_until(heard + SILENT_TIME) => return,
        }
    }
}

fn from_guest(link: &Link, id: u64, ask: Ask) {
    let mut inner = link.lock();
    // Whoever was sent away a moment ago is not on the list any more.
    let Some(open) = inner.open.as_mut() else { return };
    let Some(person) = open.people.get_mut(&id) else { return };
    match ask {
        Ask::Chat { text } => link.chat(open, id, &text),
        Ask::Point { x, y } => link.point(open, id, Some((x, y))),
        Ask::Away {} => link.point(open, id, None),
        Ask::Busy { on } => {
            person.busy = on;
            link.tell_people(&inner);
        }
        Ask::React { e } => link.say(To::Party, &json!({ "t": "react", "name": person.name, "e": e })),
        ask => {
            let from = if person.role == Role::Phone { Value::Null } else { json!(person.name) };
            link.say(To::App, &json!({ "t": "do", "from": from, "id": id, "ask": ask }));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const AT_HOME: Sender = Sender { ip: IpAddr::V4(Ipv4Addr::LOCALHOST), home: true };

    #[test]
    fn websites_stay_out_of_the_internet_side() {
        let ask = |path: &str, pairs: &[(&'static str, &str)]| {
            let mut headers = HeaderMap::new();
            for (name, value) in pairs { headers.insert(*name, value.parse().unwrap()); }
            allowed("https", "two-words.trycloudflare.com", path, &headers)
        };
        let host = ("host", "two-words.trycloudflare.com");
        assert!(ask("/", &[host]));
        assert!(ask("/socket", &[host, ("origin", "https://two-words.trycloudflare.com")]));
        assert!(ask("/socket", &[host, ("origin", "http://127.0.0.1:4795")]));
        assert!(!ask("/socket", &[host]));
        assert!(!ask("/socket", &[host, ("origin", "http://two-words.trycloudflare.com")]));
        assert!(!ask("/socket", &[host, ("origin", "https://other.trycloudflare.com")]));
        assert!(!ask("/", &[("host", "other.trycloudflare.com")]));
        assert!(!ask("/", &[("host", "127.0.0.1:4796")]));
    }

    #[tokio::test]
    async fn from_elsewhere_only_friends_get_in() {
        let (link, _) = party(&[]);
        let phone = Code::new().unwrap();
        let friend = link.lock().open.as_ref().unwrap().friend.clone().unwrap();
        link.lock().open.as_mut().unwrap().phone = Some(phone.clone());
        let hello = |code: &str| Hello { code: code.into(), name: String::new() };
        let away = |ip: &str| Sender { ip: ip.parse().unwrap(), home: false };
        assert_eq!(let_in(&link, away("203.0.113.5"), &hello(&phone.text())).err(), Some("wrong"));
        assert_eq!(let_in(&link, AT_HOME, &hello(&phone.text())).ok().map(|guest| guest.role), Some(Role::Phone));
        assert_eq!(let_in(&link, away("203.0.113.5"), &hello(&friend.text())).ok().map(|guest| guest.role), Some(Role::Friend));
        // One who guesses is locked out alone, but with every address of their connection.
        for index in 0..10 { assert_eq!(let_in(&link, away(&format!("2001:db8:1:2::{index}")), &hello("nope")).err(), Some("wrong")); }
        assert_eq!(let_in(&link, away("2001:db8:1:2:ffff::1"), &hello(&friend.text())).err(), Some("wait"));
        assert!(let_in(&link, away("2001:db8:1:3::1"), &hello(&friend.text())).is_ok());
        assert!(let_in(&link, AT_HOME, &hello(&friend.text())).is_ok());
    }

    #[test]
    fn the_sender_is_the_one_cloudflare_names() {
        let mut headers = HeaderMap::new();
        assert_eq!(sender(&headers), None);
        headers.insert("x-forwarded-for", "203.0.113.9".parse().unwrap());
        assert_eq!(sender(&headers), None);
        headers.insert("cf-connecting-ip", "203.0.113.5".parse().unwrap());
        assert_eq!(sender(&headers), Some("203.0.113.5".parse().unwrap()));
        headers.append("cf-connecting-ip", "203.0.113.6".parse().unwrap());
        assert_eq!(sender(&headers), None);
    }

    #[test]
    fn websites_stay_out_of_the_network_side() {
        let ask = |path: &str, pairs: &[(&'static str, &str)]| {
            let mut headers = HeaderMap::new();
            for (name, value) in pairs { headers.insert(*name, value.parse().unwrap()); }
            network_allowed("192.168.1.5:4796", path, &headers)
        };
        let host = ("host", "192.168.1.5:4796");
        assert!(ask("/", &[host]));
        assert!(ask("/socket", &[host, ("origin", "http://192.168.1.5:4796")]));
        assert!(ask("/socket", &[host, ("origin", "http://127.0.0.1:4795")]));
        assert!(!ask("/socket", &[host]));
        assert!(!ask("/socket", &[host, ("origin", "null")]));
        assert!(!ask("/socket", &[host, ("origin", "https://example.com")]));
        assert!(!ask("/", &[("host", "evil.example:4796")]));
        assert!(!ask("/", &[]));
    }

    #[tokio::test]
    async fn the_door_opens_and_closes() {
        let link = Link::new();
        let hello = |code: &str| Hello { code: code.into(), name: String::new() };
        let from = AT_HOME;
        assert!(status(&link.lock())["phone"].is_null());
        assert_eq!(let_in(&link, from, &hello("0000-0000-0000")).err(), Some("off"));

        let open = open_door(&link, APPS[0]).unwrap();
        let address = open.addresses[0].1;
        link.lock().open = Some(open);
        assert!(tokio::net::TcpStream::connect(address).await.is_ok());
        // Nothing is switched on yet, so no code fits.
        assert_eq!(let_in(&link, from, &hello("0000-0000-0000")).err(), Some("wrong"));
        let code = Code::new().unwrap();
        link.lock().open.as_mut().unwrap().friend = Some(code.clone());
        assert!(let_in(&link, from, &hello(&code.text())).is_ok());

        link.close(&mut link.lock(), "stopped");
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert!(tokio::net::TcpStream::connect(address).await.is_err());
        assert_eq!(let_in(&link, from, &hello(&code.text())).err(), Some("off"));
    }

    /// A door with the friends' side on, and as many friends as names.
    fn party(names: &[&str]) -> (Shared, Vec<Guest>) {
        let link = Link::new();
        let code = Code::new().unwrap();
        let mut open = open_door(&link, APPS[0]).unwrap();
        open.friend = Some(code.clone());
        link.lock().open = Some(open);
        let from = AT_HOME;
        let guests = names.iter().map(|name| let_in(&link, from, &Hello { code: code.text(), name: (*name).into() }).ok().unwrap()).collect();
        (link, guests)
    }

    fn said(events: &mut broadcast::Receiver<Event>) -> Vec<(To, Value)> {
        std::iter::from_fn(|| events.try_recv().ok()).filter_map(|event| match event { Event::Say(to, text) => Some((to, serde_json::from_str(&text).unwrap())), _ => None }).collect()
    }

    #[tokio::test]
    async fn chat_reaches_everybody_and_late_ones() {
        let (link, guests) = party(&["Sam", "Ann"]);
        let mut events = link.events.subscribe();
        from_guest(&link, guests[0].id, Ask::Chat { text: " <b>hi</b>\u{202e} ".into() });
        from_guest(&link, guests[0].id, Ask::Chat { text: "\u{200b}".into() });
        from_app(&link, FromApp::Chat { text: "hello".into() });
        let said = said(&mut events);
        assert_eq!(said.len(), 2);
        assert!(said.iter().all(|(to, _)| *to == To::Party));
        assert_eq!((&said[0].1["name"], &said[0].1["text"], &said[0].1["id"]), (&json!("Sam"), &json!("<b>hi</b>"), &json!(guests[0].id)));
        assert_eq!((&said[1].1["name"], &said[1].1["id"], &said[1].1["n"]), (&json!("Host"), &json!(0), &json!(2)));

        // Guests together can't flood the room, and only the last ones are kept.
        for _ in 0..200 { from_guest(&link, guests[1].id, Ask::Chat { text: "again".into() }); }
        assert!(link.lock().open.as_ref().unwrap().chats.len() <= 22);
        for index in 0..60 { from_app(&link, FromApp::Chat { text: format!("{index}") }); }
        let chats = link.lock().open.as_ref().unwrap().chats();
        assert_eq!(chats["list"].as_array().unwrap().len(), KEPT_CHATS);
        assert_eq!(chats["list"][KEPT_CHATS - 1]["text"], "59");

        // Sent away: nothing gets through any more.
        link.lock().open.as_mut().unwrap().people.remove(&guests[0].id);
        let mut events = link.events.subscribe();
        from_guest(&link, guests[0].id, Ask::Chat { text: "still here".into() });
        assert!(events.try_recv().is_err());
    }

    #[tokio::test]
    async fn a_new_link_forgets_the_chat() {
        let (link, _) = party(&[]);
        from_app(&link, FromApp::Chat { text: "secret".into() });
        assert!(start(State(link.clone()), HeaderMap::new(), Json(Switch { what: What::Phone })).await.is_ok());
        assert_eq!(link.lock().open.as_ref().unwrap().chats.len(), 1);
        assert!(start(State(link.clone()), HeaderMap::new(), Json(Switch { what: What::Together })).await.is_ok());
        assert_eq!(link.lock().open.as_ref().unwrap().chats.len(), 0);
        from_app(&link, FromApp::Chat { text: "secret".into() });
        let _ = stop(State(link.clone()), Json(Switch { what: What::Together })).await;
        assert_eq!(link.lock().open.as_ref().unwrap().chats.len(), 0);
        // With only the phone left there is nobody to write to.
        from_app(&link, FromApp::Chat { text: "secret".into() });
        assert_eq!(link.lock().open.as_ref().unwrap().chats.len(), 0);
    }

    #[tokio::test]
    async fn pointers_have_a_name_and_a_color() {
        let (link, guests) = party(&["Sam", "Ann"]);
        let mut points = link.points.subscribe();
        let mut events = link.events.subscribe();
        from_guest(&link, guests[1].id, Ask::Point { x: 0.25, y: 0.5 });
        let (from, text) = points.try_recv().unwrap();
        assert_eq!(from, guests[1].id);
        assert_eq!(serde_json::from_str::<Value>(&text).unwrap(), json!({ "t": "point", "id": guests[1].id, "name": "Ann", "color": 2, "x": 0.25, "y": 0.5 }));
        from_app(&link, FromApp::Point { x: 7.0, y: 0.5 });
        assert!(points.try_recv().is_err());
        from_app(&link, FromApp::Away);
        assert_eq!(points.try_recv().unwrap().0, HOST);
        // They never take room away from what must not get lost.
        assert!(events.try_recv().is_err());

        from_app(&link, FromApp::Did { id: guests[0].id, what: wire::Deed::Pause });
        assert_eq!(said(&mut events), vec![(To::Friends, json!({ "t": "did", "id": guests[0].id, "name": "Sam", "what": "pause" }))]);

        // The color of somebody who left is free again.
        link.lock().open.as_mut().unwrap().people.remove(&guests[0].id);
        assert_eq!(link.lock().open.as_ref().unwrap().free_color(), 1);
    }

    /// Only this part, without the tray and the screens, for trying the pages in browsers:
    /// FROSTY_PORT=4870 cargo test link_alone -- --ignored
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "runs until it is stopped"]
    async fn link_alone() {
        let router = Router::new()
            .route("/hello", get(|| async { Json(json!({ "name": "frosty-companion" })) }))
            .nest("/link", routes())
            .layer(middleware::from_fn(guard::guard));
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, guard::port())).await.unwrap();
        axum::serve(listener, router).await.unwrap();
    }
}
