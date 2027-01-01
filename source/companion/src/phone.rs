//! Movies on the phone: the whole app, in the browser of a phone at home.
//!
//! The door is a listener on the home network. It is there only after the person switched it on, and stays on over a
//! restart. It hands out the files of Movies and answers the few questions that app asks a streaming server, so the
//! app on the phone is the same one as on the PC. The film comes from here too, see phone/film.rs.
//!
//! Who gets in: a phone that showed the code of the QR picture once. The code works for one phone and fifteen
//! minutes. After that the phone is known by a long random word in a cookie, until it is removed on the PC.
//!
//! The login: this connection is plain http, because no browser trusts a certificate for an address at home. So the
//! Stremio key never goes over it in the open. Movies on the PC locks it with a secret that is only in the QR picture,
//! which travels through the camera and not through the network. What passes here, and is kept here, is the locked
//! text. The secret stays on the phone.
//!
//! Saved on the home screen: an iPhone gives such an icon cookies and storage of its own, empty at first. So the icon
//! carries the word and the secret behind the # of its address, which is never sent, and its page lets itself in again.
//!
//! Stremio's own server refuses pages from other devices, and that stays so. The phone never reaches it: only this
//! program asks it, for the three things below and for the film, and only for a phone that was let in.
mod film;

use crate::{apps, guard, link::{self, net::{self, Kind}, qr, wire::{clean, Answer, Code, Tries}}, live::same};
use axum::{
    body::{to_bytes, Body, Bytes},
    extract::{Path, Query, RawQuery, Request, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Extension, Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fmt::Write,
    io::Read,
    net::{Ipv4Addr, SocketAddr},
    path::PathBuf,
    sync::{Arc, LazyLock, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tokio::{net::TcpListener, sync::{Notify, Semaphore}, task::JoinHandle};

/// Always the same one, so the phone finds it again.
const STEP: u16 = 21;
/// Stremio's own server on this PC.
const SERVER: &str = "http://127.0.0.1:11470";
const COOKIE: &str = "movies";
const CODE_TIME: Duration = Duration::from_secs(15 * 60);
const MAX_PHONES: usize = 8;
const MAX_CONNECTIONS: usize = 64;
/// How long one question of the app on this PC waits.
const ASK_TIME: Duration = Duration::from_secs(240);
/// A wish older than this is nobody's wish any more.
const WISH_TIME: Duration = Duration::from_secs(60);
/// The app reports every few seconds while something plays.
const NOW_TIME: Duration = Duration::from_secs(15);

#[derive(Serialize, Deserialize, Clone)]
struct Known { id: u64, name: String, word: String, #[serde(default)] login: Option<String> }

#[derive(Serialize, Deserialize, Default)]
struct Saved { #[serde(default)] on: bool, #[serde(default)] phones: Vec<Known>, /* How far a skip goes, in milliseconds. */ #[serde(default)] skip: Option<u32> }

/// One QR picture.
struct Offer { code: Code, secret: String, login: Option<String>, at: Instant }

/// What plays on the PC right now.
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Now { route: String, title: String, time_ms: f64, paused: bool, #[serde(default)] skip_ms: Option<u32>, #[serde(skip)] at: Option<Instant> }

struct Door { kind: Kind, address: SocketAddr, task: JoinHandle<()> }

impl Drop for Door { fn drop(&mut self) { self.task.abort(); } }

#[derive(Default)]
struct Inner { saved: Saved, offer: Option<Offer>, tries: Tries, doors: Vec<Door>, now: Option<Now>, wish: Option<(Instant, Value)>, watch: Option<JoinHandle<()>> }

/// `file` is where the phones are remembered. Tests have none.
pub struct Phone { file: Option<PathBuf>, inner: Mutex<Inner>, wishes: Notify, films: film::Films }

type Shared = Arc<Phone>;

static PHONE: LazyLock<Shared> = LazyLock::new(|| Arc::new(Phone { file: Some(file()), inner: Mutex::default(), wishes: Notify::new(), films: film::Films::default() }));

fn file() -> PathBuf { crate::data_dir().join("phone.json") }

fn random_word() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| error.to_string())?;
    Ok(bytes.iter().fold(String::new(), |mut text, byte| { let _ = write!(text, "{byte:02x}"); text }))
}

impl Phone {
    fn lock(&self) -> MutexGuard<'_, Inner> { self.inner.lock().unwrap_or_else(|error| error.into_inner()) }

    fn save(&self, saved: &Saved) {
        let Some(path) = &self.file else { return };
        // First beside it, so a power cut never leaves half a file.
        let fresh = path.with_extension("new");
        if let Ok(text) = serde_json::to_string_pretty(saved) {
            if std::fs::write(&fresh, text).is_ok() { let _ = std::fs::rename(fresh, path); }
        }
    }

    fn keep_skip(&self, saved: &mut Saved, skip: Option<u32>) {
        if skip.is_none_or(|skip| !(500..=600_000).contains(&skip)) || saved.skip == skip { return; }
        saved.skip = skip;
        self.save(saved);
    }

    /// Hands something to the app on this PC.
    fn wish(&self, wish: Value) {
        self.lock().wish = Some((Instant::now(), wish));
        self.wishes.notify_waiters();
    }

    fn take_wish(&self) -> Option<Value> {
        let (at, wish) = self.lock().wish.take()?;
        (at.elapsed() < WISH_TIME).then_some(wish)
    }
}

/// Called when the companion starts. Opens the door again if it was open.
pub async fn resume() {
    tokio::task::spawn_blocking(film::sweep);
    let saved = std::fs::read_to_string(file()).ok().and_then(|text| serde_json::from_str::<Saved>(&text).ok()).unwrap_or_default();
    let on = saved.on;
    PHONE.lock().saved = saved;
    if on { open(&PHONE); }
}

fn port() -> u16 {
    if cfg!(debug_assertions) {
        if let Some(port) = std::env::var("FROSTY_PHONE_PORT").ok().and_then(|text| text.parse().ok()) { return port; }
    }
    guard::port() + STEP
}

/// Keeps the door at every address this PC has at home. The network may come later than the companion, and the
/// router may give the PC another address.
fn open(phone: &Shared) {
    doors(phone);
    let mut inner = phone.lock();
    if inner.watch.is_some() { return; }
    let phone = phone.clone();
    inner.watch = Some(tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(10)).await;
            doors(&phone);
        }
    }));
}

fn doors(phone: &Shared) {
    let wanted: Vec<(Kind, SocketAddr)> = net::addresses().into_iter().map(|(kind, ip)| (kind, SocketAddr::from((ip, port())))).collect();
    let mut inner = phone.lock();
    inner.doors.retain(|door| !door.task.is_finished() && wanted.iter().any(|(_, address)| *address == door.address));
    for (kind, address) in wanted {
        if inner.doors.iter().any(|door| door.address == address) { continue; }
        let listener = std::net::TcpListener::bind(address).and_then(|listener| { listener.set_nonblocking(true)?; TcpListener::from_std(listener) });
        let Ok(listener) = listener else { continue };
        let pages = network_routes(phone.clone(), address);
        inner.doors.push(Door { kind, address, task: tokio::spawn(link::serve(listener, pages, Arc::new(Semaphore::new(MAX_CONNECTIONS)))) });
    }
}

fn close(inner: &mut Inner) {
    if let Some(watch) = inner.watch.take() { watch.abort(); }
    inner.doors.clear();
    inner.offer = None;
}

// The side for our own app on this PC, behind guard.rs.

pub fn routes() -> Router {
    Router::new()
        .route("/status", get(|State(phone): State<Shared>| async move { Json(status(&phone.lock())) }))
        .route("/start", post(start))
        .route("/stop", post(stop))
        .route("/forget", post(forget))
        .route("/wish", get(next_wish))
        .route("/now", post(now))
        .with_state(PHONE.clone())
}

fn status(inner: &Inner) -> Value {
    let offer = inner.offer.as_ref().filter(|offer| offer.at.elapsed() < CODE_TIME);
    let links: Vec<Value> = inner.doors.iter().map(|door| {
        let url = offer.map(|offer| format!("http://{}/#{}.{}", door.address, offer.code.text(), offer.secret));
        json!({ "kind": match door.kind { Kind::Home => "home", Kind::Private => "private" }, "address": door.address.to_string(), "qr": url.as_deref().map(qr) })
    }).collect();
    let phones: Vec<Value> = inner.saved.phones.iter().map(|phone| json!({ "id": phone.id, "name": phone.name })).collect();
    json!({ "on": inner.saved.on, "links": links, "code": offer.map(|offer| offer.code.text()), "phones": phones })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Start { secret: String, login: Option<String>, #[serde(default)] skip_ms: Option<u32> }

/// A new QR picture. The login is locked already when it gets here, and is kept only until a phone has it.
async fn start(State(phone): State<Shared>, Json(Start { secret, login, skip_ms }): Json<Start>) -> Result<Json<Value>, (StatusCode, String)> {
    let plain = |text: &str, most: usize| text.len() <= most && text.bytes().all(|byte| byte.is_ascii_alphanumeric());
    if !plain(&secret, 64) || login.as_ref().is_some_and(|login| !plain(login, 4096)) { return Err((StatusCode::BAD_REQUEST, "That did not look right.".into())); }
    let code = Code::new().map_err(|text| (StatusCode::INTERNAL_SERVER_ERROR, text))?;
    {
        let mut inner = phone.lock();
        (inner.offer, inner.tries) = (Some(Offer { code, secret, login, at: Instant::now() }), Tries::default());
        if !inner.saved.on { inner.saved.on = true; phone.save(&inner.saved); }
        phone.keep_skip(&mut inner.saved, skip_ms);
    }
    open(&phone);
    let inner = phone.lock();
    if inner.doors.is_empty() { return Err((StatusCode::SERVICE_UNAVAILABLE, "This PC is not on a home network right now. Connect it to your router first.".into())); }
    Ok(Json(status(&inner)))
}

async fn stop(State(phone): State<Shared>) -> Json<Value> {
    phone.films.clear();
    let mut inner = phone.lock();
    close(&mut inner);
    inner.saved.on = false;
    phone.save(&inner.saved);
    Json(status(&inner))
}

#[derive(Deserialize)]
struct Which { id: u64 }

async fn forget(State(phone): State<Shared>, Json(Which { id }): Json<Which>) -> Json<Value> {
    let mut inner = phone.lock();
    inner.saved.phones.retain(|known| known.id != id);
    phone.save(&inner.saved);
    Json(status(&inner))
}

/// Movies on this PC waits here until a phone wants something from it. Waiting costs nothing.
async fn next_wish(State(phone): State<Shared>) -> Response {
    let end = tokio::time::Instant::now() + ASK_TIME;
    loop {
        // Listens before it looks, so a wish that comes in between is not missed.
        let mut news = std::pin::pin!(phone.wishes.notified());
        news.as_mut().enable();
        if let Some(wish) = phone.take_wish() { return Json(wish).into_response(); }
        if tokio::time::timeout_at(end, news).await.is_err() { return StatusCode::NO_CONTENT.into_response(); }
    }
}

/// A screen of the app with a player on it. Nothing else is taken from a phone or given to one.
fn is_player(route: &str) -> bool { route.starts_with("/player/") && route.len() <= 32 * 1024 && !route.contains(|letter: char| letter.is_control() || letter.is_whitespace()) }

async fn now(State(phone): State<Shared>, Json(now): Json<Option<Now>>) -> Json<Value> {
    let mut inner = phone.lock();
    phone.keep_skip(&mut inner.saved, now.as_ref().and_then(|now| now.skip_ms));
    inner.now = now.filter(|now| is_player(&now.route) && now.time_ms.is_finite()).map(|now| Now { at: Some(Instant::now()), title: clean(&now.title, 200), ..now });
    // The app stops reporting when no phone could ever ask.
    Json(json!({ "on": inner.saved.on }))
}

// The side for the phone.

fn page(kind: &'static str, text: &'static str) -> Response { ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "no-store")], text).into_response() }

fn network_routes(phone: Shared, address: SocketAddr) -> Router {
    let known = Router::new()
        .route("/", get(app))
        .route("/login", get(login).delete(forget_login))
        .route("/here", get(here))
        .route("/pc/now", get(pc_now))
        .route("/pc/play", post(pc_play))
        .route("/pc/remote", post(pc_remote))
        // What the app asks a streaming server.
        .route("/settings", get(settings).post(|| async { Json(json!({ "success": true })) }))
        .route("/network-info", get(|| async { Json(json!({ "availableInterfaces": [] })) }))
        .route("/device-info", get(|| async { Json(json!({ "availableHardwareAccelerations": [] })) }))
        .route("/casting", get(|| async { Json(json!([])) }))
        .route("/{hash}/create", post(ask_server))
        .route("/{hash}/stats.json", get(ask_server))
        .route("/{hash}/{file}/stats.json", get(ask_server))
        .route("/subtitles.vtt", get(captions))
        .route("/hlsv2/probe", get(probe))
        .route("/hlsv2/{id}/master.m3u8", get(master))
        .route("/film/{id}/{quality}/{file}", get(piece))
        .fallback(files)
        .layer(middleware::from_fn_with_state(phone.clone(), let_in));
    Router::new()
        .route("/pair", post(pair))
        .route("/scan", get(|| async { door_page() }))
        .route("/back", post(back))
        .route("/pair.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("phone/pair.js")) }))
        .route("/pair.css", get(|| async { page("text/css; charset=utf-8", include_str!("link/page.css")) }))
        .merge(known)
        .layer(middleware::from_fn(network_guard))
        .layer(Extension(address))
        .with_state(phone)
}

/// Only our own page. A foreign name that points at this PC shows up in the host.
fn ours(address: &str, method: &Method, headers: &HeaderMap) -> bool {
    let text = |name| headers.get(name).and_then(|value: &HeaderValue| value.to_str().ok());
    text(header::HOST) == Some(address) && match text(header::ORIGIN) {
        Some(origin) => origin.strip_prefix("http://") == Some(address),
        // Browsers leave the origin out when a page only looks, and the player looks with HEAD first.
        None => method == Method::GET || method == Method::HEAD,
    }
}

async fn network_guard(Extension(address): Extension<SocketAddr>, request: Request, next: Next) -> Response {
    if !ours(&address.to_string(), request.method(), request.headers()) { return StatusCode::FORBIDDEN.into_response(); }
    let mut response = next.run(request).await;
    for (name, value) in [("x-content-type-options", "nosniff"), ("referrer-policy", "no-referrer"), ("x-frame-options", "DENY"), ("cross-origin-resource-policy", "same-origin")] {
        response.headers_mut().insert(name, HeaderValue::from_static(value));
    }
    response
}

fn word(headers: &HeaderMap) -> Option<&str> {
    headers.get_all(header::COOKIE).iter().filter_map(|value| value.to_str().ok()).flat_map(|text| text.split(';')).find_map(|part| part.trim().strip_prefix(COOKIE)?.strip_prefix('='))
}

async fn let_in(State(phone): State<Shared>, request: Request, next: Next) -> Response {
    let known = word(request.headers()).is_some_and(|word| phone.lock().saved.phones.iter().fold(false, |found, known| found | same(word, &known.word)));
    if known { return next.run(request).await; }
    if request.uri().path() != "/" { return StatusCode::UNAUTHORIZED.into_response(); }
    door_page()
}

/// Where a code is taken. A phone that is known already comes here too when it scans again, see app().
fn door_page() -> Response {
    let mut response = page("text/html; charset=utf-8", include_str!("phone/pair.html"));
    response.headers_mut().insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"));
    response
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pair { code: String, #[serde(default)] name: String }

async fn pair(State(phone): State<Shared>, Extension(from): Extension<SocketAddr>, headers: HeaderMap, Json(Pair { code, name }): Json<Pair>) -> Response {
    let no = |why: &str| (StatusCode::FORBIDDEN, why.to_string()).into_response();
    let mut inner = phone.lock();
    let inner = &mut *inner;
    if inner.offer.as_ref().is_some_and(|offer| offer.at.elapsed() > CODE_TIME) { inner.offer = None; }
    let Some(offer) = &inner.offer else { return no("old") };
    match inner.tries.check(from.ip(), Instant::now(), &code, Some(&offer.code), None) {
        Answer::In(_) => {}
        Answer::Wrong => return no("wrong"),
        Answer::Wait => return no("wait"),
        // Somebody is guessing. Who was let in before stays in.
        Answer::CloseAll => { inner.offer = None; return no("old"); }
    }
    let Ok(mut fresh) = random_word() else { return StatusCode::INTERNAL_SERVER_ERROR.into_response() };
    let login = inner.offer.take().and_then(|offer| offer.login);
    let phones = &mut inner.saved.phones;
    // A phone that scans again stays the same phone, so its icon on the home screen goes on working.
    if let Some(known) = word(&headers).and_then(|word| phones.iter_mut().find(|known| same(word, &known.word))) {
        known.login = login.clone();
        fresh = known.word.clone();
    } else {
        if phones.len() >= MAX_PHONES { phones.remove(0); }
        let name = clean(&name, 40);
        phones.push(Known { id: phones.iter().map(|known| known.id).max().unwrap_or(0) + 1, name: if name.is_empty() { "Phone".into() } else { name }, word: fresh.clone(), login: login.clone() });
    }
    phone.save(&inner.saved);
    welcome(&fresh, login)
}

fn welcome(word: &str, login: Option<String>) -> Response {
    ([(header::SET_COOKIE, format!("{COOKIE}={word}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Strict"))], Json(json!({ "login": login, "word": word }))).into_response()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Back { word: String }

/// A phone that was let in before and lost its cookie, like the icon on the home screen of an iPhone.
async fn back(State(phone): State<Shared>, Json(Back { word }): Json<Back>) -> Response {
    let login = phone.lock().saved.phones.iter().find(|known| same(&word, &known.word)).map(|known| known.login.clone());
    match login { Some(login) => welcome(&word, login), None => (StatusCode::FORBIDDEN, "gone").into_response() }
}

/// The locked login, for a phone that is let in but not logged in any more.
async fn login(State(phone): State<Shared>, headers: HeaderMap) -> Json<Value> {
    let inner = phone.lock();
    let login = word(&headers).and_then(|word| inner.saved.phones.iter().find(|known| same(word, &known.word)).and_then(|known| known.login.clone()));
    Json(json!({ "login": login, "skipMs": inner.saved.skip }))
}

/// Logged out on the phone: then it stays that way.
async fn forget_login(State(phone): State<Shared>, headers: HeaderMap) -> StatusCode {
    let mut inner = phone.lock();
    let Some(known) = word(&headers).and_then(|word| inner.saved.phones.iter_mut().find(|known| same(word, &known.word))) else { return StatusCode::NOT_FOUND };
    known.login = None;
    phone.save(&inner.saved);
    StatusCode::NO_CONTENT
}

async fn files(request: Request) -> Response { if matches!(*request.method(), Method::GET | Method::HEAD) { apps::files(request).await } else { StatusCode::NOT_FOUND.into_response() } }

/// The app itself. It has to know that it runs on a phone before its first line.
async fn app() -> Response {
    let Ok(text) = tokio::fs::read_to_string(apps::app_folder().join("index.html")).await else { return StatusCode::NOT_FOUND.into_response() };
    // With a manifest the icon on the home screen would open its address instead of the page's own, see pair.js.
    let text = text.replacen("<head>", &format!("<head><script>{}</script>", include_str!("phone/first.js")), 1);
    let text = without_manifest(text);
    ([(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], text).into_response()
}

fn without_manifest(mut text: String) -> String {
    if let Some(start) = text.find("<link rel=\"manifest\"") {
        if let Some(length) = text[start..].find('>') { text.replace_range(start..=start + length, ""); }
    }
    text
}

fn playing(phone: &Phone) -> Option<(Now, f64)> {
    let now = phone.lock().now.clone()?;
    let since = now.at?.elapsed();
    if since > NOW_TIME { return None; }
    let at = now.time_ms.max(0.0) + if now.paused { 0.0 } else { since.as_secs_f64() * 1000.0 };
    Some((now, at.round()))
}

/// The address of the film is part of the route, and the phone gets it only when it takes the film over.
async fn pc_now(State(phone): State<Shared>) -> Json<Value> {
    Json(playing(&phone).map_or(Value::Null, |(now, at)| json!({ "title": now.title, "timeMs": at, "paused": now.paused })))
}

/// "Watch here": the PC pauses and the phone goes on where it was.
async fn here(State(phone): State<Shared>) -> Response {
    let to = match playing(&phone) {
        Some((now, at)) => { phone.wish(json!({ "do": "pause" })); format!("/?at={at}#{}", now.route) }
        None => "/".into(),
    };
    match HeaderValue::from_str(&to) {
        Ok(to) => (StatusCode::SEE_OTHER, [(header::LOCATION, to)]).into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

fn remote(address: SocketAddr) -> Response {
    match link::remote(address.ip()) {
        Ok(url) => Json(json!({ "remote": url.replacen("/#", &format!("/?back={}#", address.port()), 1) })).into_response(),
        Err(text) => (StatusCode::SERVICE_UNAVAILABLE, text).into_response(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Play { route: String, time_ms: f64 }

/// "Play on the PC": opens Movies there if it is closed.
async fn pc_play(State(phone): State<Shared>, Extension(address): Extension<SocketAddr>, Json(Play { route, time_ms }): Json<Play>) -> Response {
    if !is_player(&route) || !time_ms.is_finite() { return StatusCode::BAD_REQUEST.into_response(); }
    let answer = remote(address);
    if !answer.status().is_success() { return answer; }
    phone.wish(json!({ "do": "play", "route": own_server(&route, address), "timeMs": time_ms.max(0.0) }));
    // Tests never open a window.
    if !(cfg!(debug_assertions) && std::env::var_os("FROSTY_FAKE_SCREENS").is_some()) {
        let opened = apps::open_now().await;
        if !opened.status().is_success() { phone.take_wish(); return opened; }
    }
    answer
}

async fn pc_remote(State(phone): State<Shared>, Extension(address): Extension<SocketAddr>) -> Response {
    let answer = remote(address);
    phone.wish(json!({ "do": "remote" }));
    answer
}

/// The app on the phone knows this door as its streaming server. In the PC's own app the real one takes its place.
fn own_server(route: &str, address: SocketAddr) -> String {
    let coded = |text: &str| text.replace(':', "%3A").replace('/', "%2F");
    let (from, to) = (format!("http://{address}/"), format!("{SERVER}/"));
    route.replace(&coded(&from), &coded(&to)).replace(&from, &to)
}

// The questions of the app to its streaming server.

async fn settings(Extension(address): Extension<SocketAddr>) -> Json<Value> {
    Json(json!({
        "options": [], "baseUrl": format!("http://{address}"),
        "values": {
            "appPath": "", "cacheRoot": "", "cacheSize": 0, "serverVersion": "4.20.8", "btMaxConnections": 55, "btHandshakeTimeout": 20000, "btRequestTimeout": 4000,
            "btDownloadSpeedSoftLimit": 1, "btDownloadSpeedHardLimit": 2, "btMinPeersForStable": 5, "remoteHttps": "", "localAddonEnabled": false, "transcodeHorsepower": 0.75,
            "transcodeMaxBitRate": 0, "transcodeConcurrency": 1, "transcodeTrackConcurrency": 1, "transcodeHardwareAccel": true, "transcodeProfile": null, "allTranscodeProfiles": [],
            "transcodeMaxWidth": 1920, "proxyStreamsEnabled": false
        }
    }))
}

fn is_hash(text: &str) -> bool { text.len() == 40 && text.bytes().all(|byte| byte.is_ascii_hexdigit()) }

/// Exactly these: start a torrent, and how it is going. Passed on letter by letter, with nothing of the phone's own.
fn server_path(path: &str) -> bool {
    match path.trim_start_matches('/').split('/').collect::<Vec<_>>()[..] {
        [hash, "create" | "stats.json"] => is_hash(hash),
        [hash, file, "stats.json"] => is_hash(hash) && file.parse::<i32>().is_ok(),
        _ => false,
    }
}

fn web() -> ureq::Agent {
    ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(40))).http_status_as_error(false)
        .tls_config(ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .build().into()
}

async fn ask_server(request: Request) -> Response {
    let path = request.uri().path().to_string();
    if !server_path(&path) { return StatusCode::NOT_FOUND.into_response(); }
    let post = request.method() == Method::POST;
    let Ok(body) = to_bytes(request.into_body(), 256 * 1024).await else { return StatusCode::PAYLOAD_TOO_LARGE.into_response() };
    let answer = tokio::task::spawn_blocking(move || {
        let (url, agent) = (format!("{SERVER}{path}"), web());
        let mut answer = if post { agent.post(&url).content_type("application/json").send(&body[..]) } else { agent.get(&url).call() }.ok()?;
        let mut bytes = Vec::new();
        answer.body_mut().as_reader().take(4 << 20).read_to_end(&mut bytes).ok()?;
        Some((answer.status().as_u16(), bytes))
    }).await;
    match answer {
        Ok(Some((status, bytes))) => (StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY), [(header::CONTENT_TYPE, "application/json")], bytes).into_response(),
        _ => (StatusCode::BAD_GATEWAY, "Movies has to be open on the PC for this source.").into_response(),
    }
}

#[derive(Deserialize)]
struct From { from: String }

/// Captions from an add-on, in the one form browsers read.
async fn captions(Query(From { from }): Query<From>, Extension(address): Extension<SocketAddr>) -> Response {
    let Some(url) = real_address(&from, address) else { return StatusCode::BAD_REQUEST.into_response() };
    let text = tokio::task::spawn_blocking(move || {
        let mut answer = web().get(&url).call().ok().filter(|answer| answer.status().is_success())?;
        let mut bytes = Vec::new();
        answer.body_mut().as_reader().take(4 << 20).read_to_end(&mut bytes).ok()?;
        Some(to_vtt(&bytes))
    }).await;
    match text {
        Ok(Some(text)) => ([(header::CONTENT_TYPE, "text/vtt; charset=utf-8")], text).into_response(),
        _ => StatusCode::BAD_GATEWAY.into_response(),
    }
}

fn to_vtt(bytes: &[u8]) -> String {
    // Old files have one byte for each letter. Those are nearly all from western Windows, which is close to this.
    let text = std::str::from_utf8(bytes).map_or_else(|_| bytes.iter().map(|byte| *byte as char).collect(), String::from);
    let text = text.trim_start_matches('\u{feff}').replace("\r\n", "\n").replace('\r', "\n");
    if text.starts_with("WEBVTT") { return text; }
    let lines: Vec<String> = text.lines().map(|line| if line.contains("-->") { line.replace(',', ".") } else { line.into() }).collect();
    format!("WEBVTT\n\n{}\n", lines.join("\n"))
}

// The film.

/// The address as this PC has to ask for it. The app on the phone takes this door for the streaming server.
/// Nothing else on this PC can be reached that way.
fn real_address(url: &str, door: SocketAddr) -> Option<String> {
    if !crate::media::ffmpeg::is_web_address(url) { return None; }
    if let Some(rest) = url.strip_prefix(&format!("http://{door}/")) {
        let path = rest.split(['?', '#']).next().unwrap_or_default();
        let film = path.split_once('/').is_some_and(|(hash, file)| is_hash(hash) && file.parse::<i32>().is_ok());
        return (film || path.starts_with("proxy/") && !path.contains("..")).then(|| format!("{SERVER}/{rest}"));
    }
    let uri: axum::http::Uri = url.split('#').next()?.parse().ok()?;
    let host = uri.host()?.trim_matches(['[', ']']).trim_end_matches('.').to_ascii_lowercase();
    let here = host == "localhost" || host.ends_with(".localhost") || host.parse::<std::net::IpAddr>().is_ok_and(|ip| {
        let ip = ip.to_canonical();
        ip.is_loopback() || ip.is_unspecified() || ip == door.ip() || matches!(ip, std::net::IpAddr::V4(ip) if ip.is_link_local())
    }) || host.parse::<Ipv4Addr>().is_err() && host.bytes().all(|byte| byte.is_ascii_digit() || byte == b'.' || byte == b'x');
    let server = host == "127.0.0.1" && uri.port_u16() == Some(11470);
    (!here || server || cfg!(debug_assertions)).then(|| url.into())
}

fn asked(query: Option<&str>, name: &str) -> Option<String> {
    #[derive(Deserialize)]
    struct Media { #[serde(rename = "mediaURL")] media: Option<String> }
    debug_assert_eq!(name, "mediaURL");
    // The other parts of the question come several times with the same name, so only this one is looked at.
    let part = query?.split('&').find(|part| part.starts_with("mediaURL="))?;
    Query::<Media>::try_from_uri(&format!("/?{part}").parse().ok()?).ok()?.0.media
}

async fn probe(State(phone): State<Shared>, Extension(address): Extension<SocketAddr>, RawQuery(query): RawQuery) -> Response {
    let Some(url) = asked(query.as_deref(), "mediaURL").and_then(|url| real_address(&url, address)) else { return StatusCode::BAD_REQUEST.into_response() };
    match phone.films.probe(&url).await {
        Ok(about) => Json(about).into_response(),
        Err(text) => (StatusCode::BAD_GATEWAY, text).into_response(),
    }
}

async fn master(State(phone): State<Shared>, Path(id): Path<String>, Extension(address): Extension<SocketAddr>, RawQuery(query): RawQuery) -> Response {
    if id.len() > 64 || !id.bytes().all(|byte| byte.is_ascii_alphanumeric()) { return StatusCode::BAD_REQUEST.into_response(); }
    let Some(url) = asked(query.as_deref(), "mediaURL").and_then(|url| real_address(&url, address)) else { return StatusCode::BAD_REQUEST.into_response() };
    match phone.films.master(&id, &url).await {
        Ok(text) => playlist(text),
        Err(text) => (StatusCode::BAD_GATEWAY, text).into_response(),
    }
}

fn playlist(text: String) -> Response { ([(header::CONTENT_TYPE, "application/vnd.apple.mpegurl"), (header::CACHE_CONTROL, "no-store")], text).into_response() }

async fn piece(State(phone): State<Shared>, Path((id, quality, file)): Path<(String, String, String)>) -> Response {
    let Some(film) = phone.films.get(&id) else { return StatusCode::NOT_FOUND.into_response() };
    if let Some(words) = quality.strip_prefix("words-") {
        let Ok(words) = words.parse::<usize>() else { return StatusCode::NOT_FOUND.into_response() };
        let Some(list) = film.words_list(words) else { return StatusCode::NOT_FOUND.into_response() };
        if file == "list.m3u8" { return playlist(list); }
        let Some(number) = file.strip_suffix(".vtt").and_then(|number| number.parse().ok()) else { return StatusCode::NOT_FOUND.into_response() };
        return match film.words(words, number).await {
            Ok(text) => ([(header::CONTENT_TYPE, "text/vtt; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], text).into_response(),
            Err(text) => (StatusCode::BAD_GATEWAY, text).into_response(),
        };
    }
    let Some(quality) = film::quality(&quality) else { return StatusCode::NOT_FOUND.into_response() };
    let data: Result<Bytes, &str> = match file.as_str() {
        "list.m3u8" => return playlist(film.list()),
        "init.mp4" => film.start(quality).await,
        name => match name.strip_suffix(".m4s").and_then(|number| number.parse().ok()) {
            Some(number) => film.piece(quality, number).await,
            None => return StatusCode::NOT_FOUND.into_response(),
        },
    };
    match data {
        Ok(data) => ([(header::CONTENT_TYPE, "video/mp4"), (header::CACHE_CONTROL, "no-store")], Body::from(data)).into_response(),
        Err(text) => (StatusCode::BAD_GATEWAY, text.to_string()).into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOOR: &str = "192.168.1.5:4816";

    #[test]
    fn a_phone_reaches_films_and_nothing_else_here() {
        let door: SocketAddr = DOOR.parse().unwrap();
        let hash = "a".repeat(40);
        assert_eq!(real_address(&format!("http://{DOOR}/{hash}/3?tr=x"), door), Some(format!("{SERVER}/{hash}/3?tr=x")));
        for bad in [format!("http://{DOOR}/settings"), format!("http://{DOOR}/{hash}/create"), format!("http://{DOOR}/proxy/../settings"), "file:///c:/a".into(), "http://a b".into()] {
            assert_eq!(real_address(&bad, door), None, "{bad}");
        }
        for path in ["/create", "/settings", "/aa/create", "/removeAll"] { assert!(!server_path(path)); }
        assert!(server_path(&format!("/{hash}/create")) && server_path(&format!("/{hash}/-1/stats.json")) && !server_path(&format!("/{hash}/../stats.json")) && !server_path(&format!("/{hash}/remove")));
    }

    #[test]
    fn routes_and_words() {
        assert!(is_player("/player/abc/x") && !is_player("/settings") && !is_player("/player/a\r\nb"));
        let door: SocketAddr = DOOR.parse().unwrap();
        assert_eq!(own_server("/player/x/http%3A%2F%2F192.168.1.5%3A4816%2Fa", door), "/player/x/http%3A%2F%2F127.0.0.1%3A11470%2Fa");
        let mut headers = HeaderMap::new();
        headers.insert(header::COOKIE, "a=b; movies=word; moviesx=no".parse().unwrap());
        assert_eq!(word(&headers), Some("word"));
        assert_eq!(asked(Some("videoCodecs=a&mediaURL=http%3A%2F%2Fa%2Fb%3Fc%3Dd%26e&videoCodecs=b"), "mediaURL").as_deref(), Some("http://a/b?c=d&e"));
    }

    #[test]
    fn only_our_own_page_asks() {
        let with = |name: header::HeaderName, value: &str| { let mut headers = HeaderMap::from_iter([(header::HOST, DOOR.parse().unwrap())]); headers.insert(name, value.parse().unwrap()); headers };
        let plain = with(header::HOST, DOOR);
        assert!(ours(DOOR, &Method::GET, &plain) && ours(DOOR, &Method::HEAD, &plain) && !ours(DOOR, &Method::POST, &plain));
        assert!(ours(DOOR, &Method::POST, &with(header::ORIGIN, "http://192.168.1.5:4816")));
        assert!(!ours(DOOR, &Method::GET, &with(header::ORIGIN, "http://evil.example")) && !ours(DOOR, &Method::GET, &with(header::HOST, "evil.example:4816")));
    }

    #[test]
    fn the_icon_keeps_its_own_address() {
        for link in [r#"<link rel="manifest" href="manifest.json"/>"#, r#"<link rel="manifest" href="manifest.json">"#, ""] { assert_eq!(without_manifest(format!("<head>{link}<title>")), "<head><title>"); }
    }

    #[test]
    fn captions_become_readable() {
        assert_eq!(to_vtt(b"\xef\xbb\xbf1\r\n00:00:01,500 --> 00:00:02,000\r\nHi, you\r\n"), "WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nHi, you\n");
        assert!(to_vtt(b"caf\xe9").contains("caf\u{e9}"));
    }

    /// The whole way in, as a phone goes it.
    #[tokio::test]
    async fn one_code_one_phone() {
        let phone: Shared = Arc::new(Phone { file: None, inner: Mutex::default(), wishes: Notify::new(), films: film::Films::default() });
        let code = Code::new().unwrap();
        phone.lock().offer = Some(Offer { code: code.clone(), secret: "s".into(), login: Some("locked".into()), at: Instant::now() });
        let from = Extension(SocketAddr::from(([127, 0, 0, 9], 1)));
        let asks = |code: String, headers: HeaderMap| pair(State(phone.clone()), from, headers, Json(Pair { code, name: "My phone".into() }));
        let ask = |code: String| asks(code, HeaderMap::new());
        assert_eq!(ask("0000-0000-0000".into()).await.status(), 403);
        let answer = ask(code.text()).await;
        assert_eq!(answer.status(), 200);
        let cookie = answer.headers()["set-cookie"].to_str().unwrap().to_string();
        assert!(cookie.contains("HttpOnly; SameSite=Strict"));
        assert_eq!(ask(code.text()).await.status(), 403, "a second phone needs its own code");
        let word = cookie.split(['=', ';']).nth(1).unwrap();
        assert_eq!(phone.lock().saved.phones[0].word, word);
        assert_eq!(word.len(), 64);
        assert_eq!(serde_json::from_slice::<Value>(&to_bytes(answer.into_body(), 1000).await.unwrap()).unwrap(), json!({ "login": "locked", "word": word }));

        // The icon on the home screen knows only the word.
        let again = back(State(phone.clone()), Json(Back { word: word.into() })).await;
        assert_eq!(again.headers()["set-cookie"].to_str().unwrap(), cookie);
        assert_eq!(back(State(phone.clone()), Json(Back { word: "0".repeat(64) })).await.status(), 403);
        let known = HeaderMap::from_iter([(header::COOKIE, format!("movies={word}").parse().unwrap())]);
        assert_eq!(login(State(phone.clone()), known.clone()).await.0, json!({ "login": "locked", "skipMs": null }));

        // Scanned again it is still the same phone, with the newest login.
        let code = Code::new().unwrap();
        phone.lock().offer = Some(Offer { code: code.clone(), secret: "t".into(), login: Some("newer".into()), at: Instant::now() });
        assert_eq!(asks(code.text(), known.clone()).await.headers()["set-cookie"].to_str().unwrap(), cookie);
        assert_eq!(phone.lock().saved.phones.len(), 1);
        assert_eq!(login(State(phone.clone()), known.clone()).await.0, json!({ "login": "newer", "skipMs": null }));
        assert_eq!(forget_login(State(phone.clone()), known.clone()).await, 204);
        assert_eq!(login(State(phone.clone()), known).await.0, json!({ "login": null, "skipMs": null }));
    }
}
