//! Watch on another device: whoever has the link sees and hears the film that plays in our app, in any browser.
//!
//! The film is read a second time from where it comes from, so nothing is recorded from the screen. Like in link.rs
//! there are two sides: the routes for our own app sit behind guard.rs, and the door on the home network exists only
//! while the person has it switched on. A guest gives the code once and gets a long random path for as long as the
//! connection stands. The address of the film never leaves this file and the ones in live/.
pub mod boxes;
pub mod convert;
pub mod feed;

use crate::{guard, link::{net::{self, Kind}, qr, wire::{clean, Answer, Code, Pace, Tries}}, media::ffmpeg};
use axum::{
    body::Bytes,
    extract::{ws::{Message, WebSocket, WebSocketUpgrade}, Path, Request, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Extension, Json, Router,
};
use convert::Quality;
use feed::{Piece, Run, Source};
use hyper_util::{rt::{TokioIo, TokioTimer}, service::TowerToHyperService};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, VecDeque},
    fmt::Write,
    hint::black_box,
    net::{Ipv4Addr, SocketAddr},
    sync::{Arc, LazyLock, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tokio::{
    net::TcpListener,
    sync::{watch, OwnedSemaphorePermit, Semaphore},
    task::{JoinHandle, JoinSet},
    time::timeout,
};

const MAX_VIEWERS: usize = 5;
const MAX_CONNECTIONS: usize = 64;
const HELLO_TIME: Duration = Duration::from_secs(5);
const SILENT_TIME: Duration = Duration::from_secs(60);
const SEND_TIME: Duration = Duration::from_secs(5);
/// The door closes by itself when the app is gone this long, or nothing has played for hours.
const APP_GONE: Duration = Duration::from_secs(60);
const NOTHING_PLAYED: Duration = Duration::from_secs(3 * 60 * 60);
/// A difference larger than this between two reports is a jump, in seconds.
const JUMP: f64 = 1.5;
const MAX_CAPTIONS: usize = 20_000;
/// A guest may be this many seconds behind the host. Beyond that it jumps.
const MAX_BEHIND: f64 = 40.0;
/// How long a smaller picture gets to show that it helps, before an even smaller one comes.
const STEP_TIME: Duration = Duration::from_secs(20);

static STARTED: LazyLock<Instant> = LazyLock::new(Instant::now);

fn now_ms() -> f64 { STARTED.elapsed().as_secs_f64() * 1000.0 }

/// What the app on this PC reports.
#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
enum FromApp {
    State(Box<Playing>),
    Nothing,
    /// Start and end in milliseconds of the film, and the words.
    Captions { cues: Vec<(f64, f64, String)> },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Playing {
    url: Option<String>,
    #[serde(default)]
    audio: usize,
    /// Which of the captions inside the film show. Others come as a list, see FromApp::Captions.
    words: Option<usize>,
    #[serde(default)]
    title: String,
    subtitle: Option<String>,
    duration_ms: Option<f64>,
    time_ms: f64,
    paused: bool,
    buffering: bool,
    speed: f64,
    /// How far one skip goes.
    #[serde(default = "usual_skip")]
    skip_ms: f64,
    /// When it was reported.
    #[serde(skip)]
    at: f64,
}

fn usual_skip() -> f64 { 10_000.0 }

impl Playing {
    fn sane(&self) -> bool { self.time_ms.is_finite() && self.speed.is_finite() && self.duration_ms.is_none_or(f64::is_finite) }

    /// Where the film is now, in seconds.
    fn place(&self) -> f64 {
        let since = if self.paused || self.buffering { 0.0 } else { (now_ms() - self.at).max(0.0) * self.speed.clamp(0.1, 4.0) };
        ((self.time_ms.max(0.0) + since) / 1000.0).min(self.duration_ms.filter(|length| *length > 0.0).unwrap_or(f64::MAX) / 1000.0)
    }

    /// For the guests. The address is not part of it.
    fn view(&self) -> Arc<str> {
        json!({
            "t": "state", "at": self.at, "title": clean(&self.title, 200), "subtitle": self.subtitle.as_ref().map(|text| clean(text, 200)),
            "durationMs": self.duration_ms, "timeMs": self.time_ms.max(0.0).round(), "paused": self.paused, "buffering": self.buffering, "speed": self.speed.clamp(0.1, 4.0), "skipMs": self.skip_ms.max(0.0),
        }).to_string().into()
    }
}

/// Everything that exists only while the door is open.
struct Open {
    addresses: Vec<(Kind, SocketAddr)>,
    code: Code,
    tries: Tries,
    /// Who watches, and the path that was made for them.
    viewers: BTreeMap<u64, String>,
    /// How many seconds each of them is behind the host.
    behind: BTreeMap<u64, f64>,
    quality: Quality,
    /// Smaller than asked for, because somebody's Wi-Fi can't carry more.
    smaller: Option<(Quality, Instant)>,
    playing: Option<Box<Playing>>,
    run: Option<Run>,
    way: Option<&'static str>,
    problem: Option<&'static str>,
    state: Arc<str>,
    pieces: Arc<str>,
    captions: Arc<str>,
    /// Those from inside the film, only around the moment that is watched.
    inside: Vec<(f64, f64, String)>,
    inside_text: Arc<str>,
    /// The chosen ones inside the film are pictures, not text.
    pictures: bool,
    app_seen: Instant,
    played: Instant,
    /// Skips of the guests the app has not taken yet.
    asks: VecDeque<Value>,
    tasks: Vec<JoinHandle<()>>,
}

impl Open {
    fn quality(&self) -> Quality { self.smaller.map_or(self.quality, |(quality, _)| quality) }

    fn shown_captions(&self) -> Arc<str> {
        let inside = self.playing.as_ref().is_some_and(|playing| playing.words.is_some()) && !self.pictures;
        if inside { self.inside_text.clone() } else { self.captions.clone() }
    }

    /// Where the one furthest behind is.
    fn place(&self, playing: &Playing) -> f64 { (playing.place() - self.behind.values().copied().fold(0.0, f64::max)).max(0.0) }

    fn hear(&mut self, id: u64, behind: f64, slow: bool) {
        self.behind.insert(id, behind.clamp(0.0, MAX_BEHIND));
        if !slow || self.smaller.is_some_and(|(_, at)| at.elapsed() < STEP_TIME) { return; }
        let next = match self.quality() { Quality::Best => Quality::Medium, Quality::Medium => Quality::Small, Quality::Small => return };
        self.smaller = Some((next, Instant::now()));
    }
}

impl Drop for Open {
    fn drop(&mut self) { self.tasks.iter().for_each(|task| task.abort()); }
}

#[derive(Default)]
struct Inner { open: Option<Open>, app: Option<u64>, last_id: u64, jumps: u64, closed: Option<&'static str> }

struct Live { inner: Mutex<Inner>, tick: watch::Sender<u64>, connections: Arc<Semaphore> }

type Shared = Arc<Live>;

fn nothing() -> Arc<str> { r#"{"t":"nothing"}"#.into() }

/// How long captions inside the film are kept after they showed.
const KEEP_CAPTIONS: f64 = 60_000.0;

fn captions(cues: &[(f64, f64, String)]) -> Arc<str> { json!({ "t": "captions", "inside": true, "cues": cues }).to_string().into() }

fn no_captions() -> Arc<str> { r#"{"t":"captions","cues":[]}"#.into() }

/// What the guests' pages need to fetch the picture.
fn list(run: Option<&Run>, problem: Option<&str>) -> Arc<str> {
    let pieces: Vec<Value> = run.iter().flat_map(|run| &run.pieces).map(|piece| json!([piece.number, piece.start, piece.end])).collect();
    json!({ "t": "pieces", "run": run.map(|run| run.id), "film": run.map(|run| run.film), "mime": run.map(|run| &run.mime), "done": run.is_some_and(|run| run.done), "problem": problem, "pieces": pieces }).to_string().into()
}

impl Live {
    fn new() -> Shared {
        Arc::new(Self { inner: Mutex::default(), tick: watch::channel(0).0, connections: Arc::new(Semaphore::new(MAX_CONNECTIONS)) })
    }

    fn lock(&self) -> MutexGuard<'_, Inner> { self.inner.lock().unwrap_or_else(|error| error.into_inner()) }

    fn changes(&self) -> watch::Receiver<u64> { self.tick.subscribe() }

    fn changed(&self) { self.tick.send_modify(|tick| *tick += 1); }

    fn close(&self, inner: &mut Inner, why: &'static str) {
        if inner.open.take().is_none() { return; }
        inner.closed = Some(why);
        self.changed();
    }

    // For the feed.

    /// Which film to make and from where. None as long as nobody watches.
    fn wanted(&self) -> Option<(Source, f64)> {
        let inner = self.lock();
        let open = inner.open.as_ref().filter(|open| !open.viewers.is_empty())?;
        let playing = open.playing.as_ref()?;
        Some((Source { url: playing.url.clone().unwrap_or_default(), audio: playing.audio, words: playing.words, quality: open.quality() }, open.place(playing)))
    }

    fn jumps(&self) -> u64 { self.lock().jumps }

    /// Whether the moment is, or soon will be, part of what is being made. `from` is where it started.
    fn reaches(&self, from: f64, at: f64) -> bool {
        let inner = self.lock();
        let Some(run) = inner.open.as_ref().and_then(|open| open.run.as_ref()) else { return at >= from - 1.0 && at <= from + 20.0 };
        match (run.pieces.front(), run.end()) {
            (Some(first), Some(end)) => at >= first.start.min(from) - 0.5 && (run.done || at <= end + 5.0),
            _ => at >= from - 1.0 && at <= from + 20.0,
        }
    }

    fn change_run<T>(&self, change: impl FnOnce(&mut Open, &mut u64) -> T) -> Option<T> {
        let mut inner = self.lock();
        let inner = &mut *inner;
        let open = inner.open.as_mut()?;
        let result = change(open, &mut inner.last_id);
        let pieces = list(open.run.as_ref(), open.problem);
        if *pieces != *open.pieces { open.pieces = pieces; self.changed(); }
        Some(result)
    }

    fn clear(&self, problem: Option<&'static str>) {
        self.change_run(|open, _| {
            (open.run, open.problem) = (None, problem);
            open.inside.clear();
            open.inside_text = captions(&open.inside);
        });
    }

    fn begin(&self, film: u64, mime: String, init: Bytes, way: &'static str) {
        self.change_run(|open, last_id| {
            *last_id += 1;
            open.way = Some(way);
            open.run = Some(Run { id: *last_id, film, mime, init, pieces: VecDeque::new(), done: false, way });
        });
    }

    fn add(&self, start: f64, end: f64, data: Bytes) {
        self.change_run(|open, _| {
            let Some(run) = &mut open.run else { return };
            let number = run.pieces.back().map_or(0, |piece| piece.number + 1);
            run.pieces.push_back(Piece { number, start, end, data });
        });
    }

    /// One of the captions inside the film. The same one comes again when the film is made from another moment.
    fn say(&self, (start, end, text): (f64, f64, String)) {
        let mut inner = self.lock();
        let Some(open) = inner.open.as_mut() else { return };
        let over = open.playing.as_ref().map_or(0.0, |playing| open.place(playing) * 1000.0) - KEEP_CAPTIONS;
        open.inside.retain(|cue| cue.1 > over);
        let text = text.lines().map(|line| clean(line, 300)).collect::<Vec<_>>().join("\n");
        open.inside.push((start, end, text));
        open.inside_text = captions(&open.inside);
        self.changed();
    }

    fn pictures(&self, pictures: bool) {
        let mut inner = self.lock();
        let Some(open) = inner.open.as_mut().filter(|open| open.pictures != pictures) else { return };
        open.pictures = pictures;
        self.changed();
    }

    fn finish(&self) { self.change_run(|open, _| if let Some(run) = &mut open.run { run.done = true; }); }

    fn end(&self) -> Option<f64> { self.lock().open.as_ref()?.run.as_ref()?.end() }

    fn last_way(&self) -> Option<&'static str> { self.lock().open.as_ref()?.way }

    /// Forgets what is long over. Says how long to wait when enough is there for now.
    fn ahead_enough(&self, ahead: f64, behind: f64, room: usize) -> Option<Duration> {
        self.change_run(|open, _| {
            let (at, speed) = open.playing.as_ref().map(|playing| (open.place(playing), playing.speed.clamp(0.1, 4.0)))?;
            let run = open.run.as_mut()?;
            while run.pieces.len() > 1 && run.pieces[0].end < at - behind { run.pieces.pop_front(); }
            let more = run.end()? - at - ahead;
            let size: usize = run.pieces.iter().filter(|piece| piece.end > at).map(|piece| piece.data.len()).sum();
            if more >= 0.0 { return Some(Duration::from_secs_f64((more / speed).clamp(0.1, 1.0))); }
            (size > room).then_some(Duration::from_millis(250))
        }).flatten()
    }
}

// The side for our own app.

#[derive(Deserialize)]
struct Switch { #[serde(default)] quality: Quality }

pub fn routes() -> Router { app_routes(Live::new()) }

fn app_routes(live: Shared) -> Router {
    Router::new()
        .route("/status", get(|State(live): State<Shared>| async move {
            // Looked for before the lock, because it may take a moment the first time.
            let ready = ffmpeg::find().await.is_some();
            let mut status = status(&live.lock());
            status["ready"] = json!(ready);
            Json(status)
        }))
        .route("/start", post(start))
        .route("/quality", post(quality))
        .route("/stop", post(|State(live): State<Shared>| async move {
            let mut inner = live.lock();
            live.close(&mut inner, "stopped");
            Json(status(&inner))
        }))
        .route("/app", get(|State(live): State<Shared>, socket: WebSocketUpgrade| async move {
            socket.max_message_size(4 << 20).on_upgrade(|socket| run_app(live, socket))
        }))
        .with_state(live)
}

fn status(inner: &Inner) -> Value {
    let door = inner.open.as_ref().map(|open| {
        let code = open.code.text();
        let links: Vec<Value> = open.addresses.iter().map(|(kind, address)| {
            let url = format!("http://{address}/#{code}");
            json!({ "kind": match kind { Kind::Home => "home", Kind::Private => "private" }, "address": address.to_string(), "qr": qr(&url), "url": url })
        }).collect();
        json!({ "code": code, "links": links })
    });
    json!({ "app": inner.app.is_some(), "door": door, "quality": inner.open.as_ref().map(|open| open.quality) })
}

/// How it goes, for the menu in the app.
fn watching(inner: &Inner) -> Value {
    match &inner.open {
        Some(open) => json!({ "t": "watching", "viewers": open.viewers.len(), "way": open.run.as_ref().map(|run| run.way), "pictures": open.pictures && open.playing.as_ref().is_some_and(|playing| playing.words.is_some()), "problem": open.problem }),
        None => json!({ "t": "closed", "why": inner.closed }),
    }
}

async fn start(State(live): State<Shared>, Json(Switch { quality }): Json<Switch>) -> Result<Json<Value>, (StatusCode, String)> {
    let failed = |text: String| (StatusCode::INTERNAL_SERVER_ERROR, text);
    if ffmpeg::find().await.is_none() { return Err((StatusCode::SERVICE_UNAVAILABLE, "ffmpeg is not installed on this PC".into())); }
    let code = Code::new().map_err(failed)?;
    let mut inner = live.lock();
    // Starting again makes the old link worthless.
    live.close(&mut inner, "stopped");
    inner.open = Some(open_door(&live, code, quality).map_err(failed)?);
    live.changed();
    Ok(Json(status(&inner)))
}

async fn quality(State(live): State<Shared>, Json(Switch { quality }): Json<Switch>) -> Json<Value> {
    let mut inner = live.lock();
    if let Some(open) = &mut inner.open { (open.quality, open.smaller) = (quality, None); }
    live.changed();
    Json(status(&inner))
}

async fn run_app(live: Shared, mut socket: WebSocket) {
    let mut changes = live.changes();
    let id = {
        let mut inner = live.lock();
        inner.last_id += 1;
        inner.app = Some(inner.last_id);
        inner.last_id
    };
    live.changed();
    let mut told = String::new();
    loop {
        changes.borrow_and_update();
        let (text, replaced) = {
            let inner = live.lock();
            // A newer tab of the app took over.
            if inner.app == Some(id) { (watching(&inner).to_string(), false) } else { (r#"{"t":"replaced"}"#.into(), true) }
        };
        if text != told && !send(&mut socket, &text).await || replaced { break; }
        told = text;
        let asks = live.lock().open.as_mut().map(|open| std::mem::take(&mut open.asks)).unwrap_or_default();
        for ask in asks { if !send(&mut socket, &ask.to_string()).await { break; } }
        tokio::select! {
            changed = changes.changed() => if changed.is_err() { break },
            message = socket.recv() => match message {
                Some(Ok(Message::Text(text))) => if let Ok(message) = serde_json::from_str(&text) { from_app(&live, id, message) },
                Some(Ok(Message::Close(_)) | Err(_)) | None => break,
                _ => {}
            },
        }
    }
    let mut inner = live.lock();
    if inner.app != Some(id) { return; }
    inner.app = None;
    if let Some(open) = inner.open.as_mut() {
        open.app_seen = Instant::now();
        (open.playing, open.state, open.captions) = (None, nothing(), no_captions());
    }
    live.changed();
}

fn from_app(live: &Live, id: u64, message: FromApp) {
    let mut inner = live.lock();
    if inner.app != Some(id) { return; }
    let inner = &mut *inner;
    let Some(open) = inner.open.as_mut() else { return };
    match message {
        FromApp::Nothing => (open.playing, open.state) = (None, nothing()),
        FromApp::State(mut playing) if playing.sane() => {
            playing.at = now_ms();
            if !playing.paused { open.played = Instant::now(); }
            if open.playing.as_ref().is_some_and(|before| (before.place() - playing.time_ms / 1000.0).abs() > JUMP) { inner.jumps += 1; open.behind.clear(); }
            // Another film may be much smaller.
            if open.playing.as_ref().is_some_and(|before| before.url != playing.url) { open.smaller = None; }
            open.state = playing.view();
            open.playing = Some(playing);
        }
        FromApp::State(_) => return,
        FromApp::Captions { cues } => {
            let cues: Vec<Value> = cues.into_iter().filter(|(start, end, _)| start.is_finite() && end.is_finite()).take(MAX_CAPTIONS)
                .map(|(start, end, text)| json!([start.round(), end.round(), text.lines().map(|line| clean(line, 300)).collect::<Vec<_>>().join("\n")])).collect();
            open.captions = json!({ "t": "captions", "cues": cues }).to_string().into();
        }
    }
    live.changed();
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

fn open_door(live: &Shared, code: Code, quality: Quality) -> Result<Open, String> {
    let (mut addresses, mut tasks) = (Vec::new(), Vec::new());
    for (kind, ip) in net::addresses() {
        // The ten before these belong to the phone remote.
        let Some((listener, address)) = (11..=20).find_map(|step| {
            let listener = listen(ip, guard::port() + step).ok()?;
            let address = listener.local_addr().ok()?;
            Some((listener, address))
        }) else { continue };
        addresses.push((kind, address));
        tasks.push(tokio::spawn(answer(listener, address, live.clone())));
    }
    if addresses.is_empty() { return Err("This PC is not on a home network right now. Connect it to your router first.".into()); }
    tasks.push(tokio::spawn(watch_over(live.clone())));
    tasks.push(tokio::spawn(feed::feed(live.clone())));
    let now = Instant::now();
    Ok(Open {
        addresses, code, tries: Tries::default(), viewers: BTreeMap::new(), behind: BTreeMap::new(), quality, smaller: None, playing: None, run: None, way: None, problem: None,
        state: nothing(), pieces: list(None, None), captions: no_captions(), inside: Vec::new(), inside_text: captions(&[]), pictures: false, app_seen: now, played: now, asks: VecDeque::new(), tasks,
    })
}

/// Runs only while the door is open.
async fn watch_over(live: Shared) {
    loop {
        tokio::time::sleep(Duration::from_secs(15)).await;
        let mut inner = live.lock();
        let gone = inner.app.is_none();
        let Some(open) = &inner.open else { return };
        if gone && open.app_seen.elapsed() > APP_GONE { return live.close(&mut inner, "gone"); }
        if open.played.elapsed() > NOTHING_PLAYED { return live.close(&mut inner, "idle"); }
    }
}

/// Answers one address. Stopping this task also cuts everything that is still on its way.
async fn answer(listener: TcpListener, address: SocketAddr, live: Shared) {
    let pages = network_routes(live.clone(), address);
    let mut running = JoinSet::new();
    loop {
        while running.try_join_next().is_some() {}
        let Ok(place) = live.connections.clone().acquire_owned().await else { return };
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
                // Also how long an idle line stays open. Each piece on a new one would start slowly again.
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

fn network_routes(live: Shared, address: SocketAddr) -> Router {
    Router::new()
        .route("/", get(|| async { page("text/html; charset=utf-8", include_str!("live/page.html")) }))
        .route("/page.css", get(|| async { page("text/css; charset=utf-8", include_str!("live/page.css")) }))
        .route("/page.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("live/page.js")) }))
        .route("/socket", get(guest_socket))
        .route("/v/{path}/{run}/{file}", get(film))
        .layer(middleware::from_fn_with_state(address, network_guard))
        .with_state(live)
}

/// Only our own page. A foreign name that points at this PC shows up in the host.
fn network_allowed(address: &str, path: &str, headers: &HeaderMap) -> bool {
    let text = |name| headers.get(name).and_then(|value: &HeaderValue| value.to_str().ok());
    text(header::HOST) == Some(address) && match text(header::ORIGIN) {
        Some(origin) => origin.strip_prefix("http://") == Some(address),
        // Browsers always name themselves when they open a socket.
        None => path != "/socket",
    }
}

async fn network_guard(State(address): State<SocketAddr>, request: Request, next: Next) -> Response {
    let address = address.to_string();
    if !network_allowed(&address, request.uri().path(), request.headers()) { return StatusCode::FORBIDDEN.into_response(); }
    let mut response = next.run(request).await;
    let rules = format!("default-src 'none'; script-src 'self'; style-src 'self'; media-src 'self' blob:; connect-src 'self' ws://{address}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    for (name, value) in [("content-security-policy", rules.as_str()), ("x-content-type-options", "nosniff"), ("referrer-policy", "no-referrer"), ("cross-origin-resource-policy", "same-origin"), ("cache-control", "no-store")] {
        if let Ok(value) = value.parse() { response.headers_mut().insert(name, value); }
    }
    response
}

/// Takes the same time however much of it is right.
pub fn same(given: &str, path: &str) -> bool {
    given.len() == path.len() && black_box(given.bytes().zip(path.bytes()).fold(0u8, |sum, (a, b)| black_box(sum | (a ^ b)))) == 0
}

/// One piece of the film. The path is random, 160 bits long, and only good while its owner is connected.
async fn film(State(live): State<Shared>, Path((path, id, file)): Path<(String, u64, String)>) -> Response {
    let found = {
        let inner = live.lock();
        inner.open.as_ref().filter(|open| open.viewers.values().fold(false, |found, known| found | same(&path, known)))
            .and_then(|open| open.run.as_ref()).filter(|run| run.id == id).and_then(|run| match file.as_str() {
                "init.mp4" => Some(("video/mp4", run.init.clone())),
                "live.m3u8" => Some(("application/vnd.apple.mpegurl", playlist(run).into())),
                name => {
                    let number: u64 = name.strip_suffix(".m4s")?.parse().ok()?;
                    run.pieces.iter().find(|piece| piece.number == number).map(|piece| ("video/mp4", piece.data.clone()))
                }
            })
    };
    match found {
        Some((kind, data)) => ([(header::CONTENT_TYPE, kind)], data).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

/// For iPhones that only know this way. The date of each piece is its time in the film, counted from the year 2000.
fn playlist(run: &Run) -> String {
    let longest = run.pieces.iter().map(|piece| piece.end - piece.start).fold(12.0, f64::max).ceil();
    let mut text = format!("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:{longest}\n#EXT-X-MEDIA-SEQUENCE:{}\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-MAP:URI=\"init.mp4\"\n", run.pieces.front().map_or(0, |piece| piece.number));
    for Piece { number, start, end, .. } in &run.pieces {
        let (days, seconds) = ((start / 86400.0).floor() as u32 % 28, start.max(0.0) % 86400.0);
        let _ = write!(text, "#EXT-X-PROGRAM-DATE-TIME:2000-01-{:02}T{:02}:{:02}:{:06.3}Z\n#EXTINF:{:.5},\n{number}.m4s\n", days + 1, (seconds / 3600.0) as u32, (seconds / 60.0) as u32 % 60, seconds % 60.0, end - start);
    }
    if run.done { text += "#EXT-X-ENDLIST\n"; }
    text
}

async fn guest_socket(State(live): State<Shared>, Extension(from): Extension<SocketAddr>, Extension(place): Extension<Arc<OwnedSemaphorePermit>>, socket: WebSocketUpgrade) -> Response {
    socket.max_message_size(256).max_frame_size(256).on_upgrade(move |socket| async move {
        run_guest(live, socket, from).await;
        drop(place);
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Hello { code: String }

/// What a guest can ask for: to skip so many times, or to go to a moment. The film on the PC goes there, for everybody.
#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "lowercase", deny_unknown_fields)]
enum Ask { Skip { n: i8 }, Seek { ms: f64 } }

fn ask(live: &Live, ask: Ask) {
    let mut inner = live.lock();
    let Some(open) = inner.open.as_mut().filter(|open| open.playing.is_some() && open.asks.len() < 20) else { return };
    open.asks.push_back(match ask {
        Ask::Skip { n } => json!({ "t": "do", "do": "skip", "n": n }),
        Ask::Seek { ms } if ms.is_finite() => json!({ "t": "do", "do": "seek", "ms": ms.clamp(0.0, 1e9).round() }),
        Ask::Seek { .. } => return,
    });
    live.changed();
}

/// How late it is here, to stay in step. With it comes how far behind the
/// host they are, and whether their Wi-Fi is too slow for the picture.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Ping { c: f64, #[serde(default)] behind: f64, #[serde(default)] slow: bool }

/// Checks the code. The error is what the guest's page gets to know.
fn let_in(live: &Live, from: SocketAddr, code: &str) -> Result<(u64, String), &'static str> {
    let mut inner = live.lock();
    inner.last_id += 1;
    let id = inner.last_id;
    let Some(open) = inner.open.as_mut() else { return Err("off") };
    match open.tries.check(from.ip(), Instant::now(), code, None, Some(&open.code)) {
        Answer::In(_) => {
            if open.viewers.len() >= MAX_VIEWERS { return Err("full"); }
            let mut bytes = [0u8; 20];
            getrandom::fill(&mut bytes).map_err(|_| "off")?;
            let path = bytes.iter().fold(String::new(), |mut text, byte| { let _ = write!(text, "{byte:02x}"); text });
            open.viewers.insert(id, path.clone());
            live.changed();
            Ok((id, path))
        }
        Answer::Wrong => Err("wrong"),
        Answer::Wait => Err("wait"),
        Answer::CloseAll => { live.close(&mut inner, "guessing"); Err("off") }
    }
}

/// Takes the guest off the list however the connection ends.
struct Seat(Shared, u64);

impl Drop for Seat {
    fn drop(&mut self) {
        if self.0.lock().open.as_mut().is_some_and(|open| { open.behind.remove(&self.1); open.viewers.remove(&self.1).is_some() }) { self.0.changed(); }
    }
}

async fn run_guest(live: Shared, mut socket: WebSocket, from: SocketAddr) {
    let Ok(Some(Ok(Message::Text(text)))) = timeout(HELLO_TIME, socket.recv()).await else { return };
    let Ok(Hello { code }) = serde_json::from_str(&text) else { return };
    let mut changes = live.changes();
    let no = |why: &str| json!({ "t": "no", "why": why }).to_string();
    let (id, path) = match let_in(&live, from, &code) {
        Ok(found) => found,
        Err(why) => { send(&mut socket, &no(why)).await; return }
    };
    let _seat = Seat(live.clone(), id);
    if !send(&mut socket, &json!({ "t": "hi", "path": path }).to_string()).await { return; }

    let mut sent: [Option<Arc<str>>; 3] = Default::default();
    let mut pace = Pace::new(Instant::now());
    let mut heard = tokio::time::Instant::now();
    loop {
        changes.borrow_and_update();
        let current = live.lock().open.as_ref().filter(|open| open.viewers.contains_key(&id)).map(|open| [open.state.clone(), open.pieces.clone(), open.shown_captions()]);
        let Some(current) = current else { send(&mut socket, &no("off")).await; return };
        for (sent, text) in sent.iter_mut().zip(current) {
            if sent.as_ref().is_some_and(|sent| Arc::ptr_eq(sent, &text)) { continue; }
            if !send(&mut socket, &text).await { return; }
            *sent = Some(text);
        }
        tokio::select! {
            changed = changes.changed() => if changed.is_err() { return },
            message = socket.recv() => {
                heard = tokio::time::Instant::now();
                if !pace.allow(Instant::now()) { return; }
                match message {
                    Some(Ok(Message::Text(text))) => {
                        if let Ok(wish) = serde_json::from_str::<Ask>(&text) { ask(&live, wish); continue; }
                        let Some(Ping { c, behind, slow }) = serde_json::from_str(&text).ok().filter(|ping: &Ping| ping.c.is_finite() && ping.behind.is_finite()) else { return };
                        if let Some(open) = live.lock().open.as_mut() { open.hear(id, behind, slow); }
                        if !send(&mut socket, &json!({ "t": "pong", "c": c, "s": now_ms() }).to_string()).await { return; }
                    }
                    Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
                    _ => return,
                }
            }
            _ = tokio::time::sleep_until(heard + SILENT_TIME) => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_guest_skips_for_everybody() {
        let (live, ..) = opened();
        let read = |text: &str| serde_json::from_str::<Ask>(text);
        ask(&live, read(r#"{"do":"skip","n":1}"#).unwrap());
        assert!(live.lock().open.as_ref().unwrap().asks.is_empty(), "nothing plays");
        from_app(&live, 1, playing(20_000.0));
        ask(&live, read(r#"{"do":"skip","n":-2}"#).unwrap());
        ask(&live, read(r#"{"do":"seek","ms":-5}"#).unwrap());
        assert_eq!(live.lock().open.as_ref().unwrap().asks, [json!({ "t": "do", "do": "skip", "n": -2 }), json!({ "t": "do", "do": "seek", "ms": 0.0 })]);
        for _ in 0..50 { ask(&live, Ask::Skip { n: 1 }); }
        assert_eq!(live.lock().open.as_ref().unwrap().asks.len(), 20);
        for bad in [r#"{"do":"stop"}"#, r#"{"do":"skip","n":1,"url":"x"}"#, r#"{"do":"skip","n":1000}"#, r#"{"c":1}"#] { assert!(read(bad).is_err(), "{bad}"); }
    }

    #[tokio::test]
    async fn slow_wifi_gets_a_smaller_picture() {
        let (live, ..) = opened();
        let mut inner = live.lock();
        let open = inner.open.as_mut().unwrap();
        open.hear(1, 3.0, false);
        assert!(open.quality() == Quality::Best);
        open.hear(1, 1e9, true);
        assert!(open.quality() == Quality::Medium && open.behind[&1] == MAX_BEHIND);
        open.hear(1, 4.0, true);
        assert!(open.quality() == Quality::Medium, "the step gets time to help first");
    }

    const FILM: &str = "http://127.0.0.1:9/secret-key/film.mkv";

    fn playing(time_ms: f64) -> FromApp {
        serde_json::from_value(json!({ "t": "state", "url": FILM, "audio": 1, "title": "Film", "subtitle": null, "durationMs": 600000, "timeMs": time_ms, "paused": true, "buffering": false, "speed": 1 })).unwrap()
    }

    fn opened() -> (Shared, SocketAddr, String) {
        let live = Live::new();
        let code = Code::new().unwrap();
        let mut open = open_door(&live, code.clone(), Quality::Best).unwrap();
        // The tests play the part of the feed themselves.
        open.tasks.pop().unwrap().abort();
        let address = open.addresses[0].1;
        let mut inner = live.lock();
        (inner.open, inner.app) = (Some(open), Some(1));
        drop(inner);
        (live, address, code.text())
    }

    #[test]
    fn only_our_own_page() {
        let ask = |path: &str, pairs: &[(&'static str, &str)]| {
            let mut headers = HeaderMap::new();
            for (name, value) in pairs { headers.insert(*name, value.parse().unwrap()); }
            network_allowed("192.168.1.5:4806", path, &headers)
        };
        let host = ("host", "192.168.1.5:4806");
        assert!(ask("/", &[host]));
        assert!(ask("/socket", &[host, ("origin", "http://192.168.1.5:4806")]));
        assert!(!ask("/socket", &[host]));
        assert!(!ask("/socket", &[host, ("origin", "http://127.0.0.1:4795")]));
        assert!(!ask("/", &[host, ("origin", "https://example.com")]));
        assert!(!ask("/", &[("host", "evil.example:4806")]));
        assert!(!ask("/", &[]));
    }

    #[tokio::test]
    async fn the_film_needs_a_guest_and_a_path() {
        let (live, address, code) = opened();
        let from = SocketAddr::from(([127, 0, 0, 1], 5));
        from_app(&live, 1, playing(60_000.0));
        assert_eq!(live.wanted(), None, "nobody watches, so nothing is made");
        assert_eq!(let_in(&live, from, "0000-0000-0000"), Err("wrong"));

        let (id, path) = let_in(&live, from, &code).unwrap();
        assert_eq!(live.wanted(), Some((Source { url: FILM.into(), audio: 1, words: None, quality: Quality::Best }, 60.0)));
        live.begin(1, "video/mp4".into(), Bytes::from_static(b"init"), "copy");
        live.add(58.0, 64.0, Bytes::from_static(b"piece"));
        let run = live.lock().open.as_ref().unwrap().run.as_ref().unwrap().id;

        let get = |target: String| async move {
            use tokio::io::{AsyncReadExt, AsyncWriteExt};
            let mut stream = tokio::net::TcpStream::connect(address).await.unwrap();
            stream.write_all(format!("GET {target} HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
            let mut answer = String::new();
            stream.read_to_string(&mut answer).await.unwrap();
            answer
        };
        let whole = get(format!("/v/{path}/{run}/0.m4s")).await;
        assert!(whole.starts_with("HTTP/1.1 200") && whole.ends_with("piece") && whole.contains("no-store") && whole.contains("default-src 'none'"));
        assert!(get(format!("/v/{path}/{run}/live.m3u8")).await.contains("2000-01-01T00:00:58.000Z\n#EXTINF:6.00000,\n0.m4s"));
        for bad in [format!("/v/{}/{run}/0.m4s", "0".repeat(40)), format!("/v/{path}/{}/0.m4s", run + 1), format!("/v/{path}/{run}/1.m4s"), format!("/v/{path}/{run}/..%2finit.mp4"), format!("/v//{run}/0.m4s")] {
            assert!(get(bad.clone()).await.starts_with("HTTP/1.1 404"), "{bad}");
        }

        // Nothing a guest ever gets says where the film comes from.
        let texts = { let inner = live.lock(); let open = inner.open.as_ref().unwrap(); [open.state.clone(), open.pieces.clone(), open.shown_captions()] };
        assert!(texts.iter().all(|text| !text.contains("secret") && !text.contains("127.0.0.1")));

        drop(Seat(live.clone(), id));
        assert_eq!(live.wanted(), None);
        assert!(get(format!("/v/{path}/{run}/0.m4s")).await.starts_with("HTTP/1.1 404"), "the path ends with its guest");
        live.close(&mut live.lock(), "stopped");
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert!(tokio::net::TcpStream::connect(address).await.is_err());
    }

    #[tokio::test]
    async fn limits() {
        let (live, _, code) = opened();
        let from = |last: u8| SocketAddr::from(([127, 0, 0, last], 5));
        for _ in 0..MAX_VIEWERS { assert!(let_in(&live, from(1), &code).is_ok()); }
        assert_eq!(let_in(&live, from(1), &code), Err("full"));
        for _ in 0..10 { assert_eq!(let_in(&live, from(2), "wrong"), Err("wrong")); }
        assert_eq!(let_in(&live, from(2), &code), Err("wait"), "even the right code has to wait now");
        assert_eq!(let_in(&live, from(3), "wrong"), Err("wrong"));
    }

    #[tokio::test]
    async fn keeps_only_what_is_near() {
        let (live, _, code) = opened();
        let_in(&live, SocketAddr::from(([127, 0, 0, 1], 5)), &code).unwrap();
        from_app(&live, 1, playing(100_000.0));
        assert!(live.reaches(100.0, 101.0) && !live.reaches(100.0, 130.0) && !live.reaches(100.0, 50.0));
        live.begin(1, "video/mp4".into(), Bytes::new(), "copy");
        for step in 0..10 {
            live.add(70.0 + step as f64 * 6.0, 76.0 + step as f64 * 6.0, Bytes::from_static(b"piece"));
            assert_eq!(live.ahead_enough(30.0, 15.0, 1 << 20).is_some(), step == 9);
        }
        assert!(live.ahead_enough(1000.0, 15.0, 10).is_some(), "too much for the memory");
        let first = live.lock().open.as_ref().unwrap().run.as_ref().unwrap().pieces[0].start;
        assert_eq!(first, 82.0);
        assert!(live.reaches(100.0, 85.0) && live.reaches(100.0, 134.0) && !live.reaches(100.0, 60.0) && !live.reaches(100.0, 140.0));

        // Playing on is no jump, going somewhere else is.
        from_app(&live, 1, playing(100_500.0));
        assert_eq!(live.jumps(), 0);
        from_app(&live, 1, playing(300_000.0));
        assert_eq!(live.jumps(), 1);
    }

    /// Only this part, for trying the page in browsers: FROSTY_PORT=4870 cargo test live_alone -- --ignored
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "runs until it is stopped"]
    async fn live_alone() {
        let router = Router::new()
            .route("/hello", get(|| async { Json(json!({ "name": "frosty-companion" })) }))
            .nest("/live", routes())
            .layer(middleware::from_fn(guard::guard));
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, guard::port())).await.unwrap();
        axum::serve(listener, router).await.unwrap();
    }
}
