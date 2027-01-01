//! Opens our apps and hands out their files. Movies runs in the Windows player that comes with Stremio, because
//! that one plays every kind of file. It gets our page, our icon and its own storage, so the normal Stremio
//! keeps its settings and its login.
use axum::{body::Body, extract::Request, http::{header, HeaderMap, StatusCode}, response::{IntoResponse, Response}, routing::{get, post}, Json, Router};
use serde::Deserialize;
use std::{sync::Mutex, io::{Read, Write}, net::{SocketAddr, TcpStream}, os::windows::process::CommandExt, path::{Component, Path, PathBuf}, process::Command, time::{Duration, Instant}};
use windows::core::{w, BOOL, HSTRING, PCWSTR, PWSTR};
use windows::Wdk::System::Threading::{NtQueryInformationProcess, ProcessCommandLineInformation};
use windows::Win32::Foundation::*;
use windows::Win32::Storage::EnhancedStorage::{PKEY_AppUserModel_ID, PKEY_AppUserModel_RelaunchCommand, PKEY_AppUserModel_RelaunchDisplayNameResource, PKEY_AppUserModel_RelaunchIconResource};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE};
use windows::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_MOUSE};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::WindowsAndMessaging::*;

const NAME: &str = "Movies";
const PLAYER: &str = "stremio-shell-ng.exe";
const OURS: PCWSTR = w!("FrostyMovies");
const DETACHED: u32 = 0x0000_0008;

/// Beside the companion's own folder: frostysuite/movies.
fn folder() -> PathBuf {
    if cfg!(debug_assertions) { if let Some(path) = std::env::var_os("FROSTY_MOVIES") { return path.into(); } }
    std::env::current_exe().ok().and_then(|exe| Some(exe.parent()?.parent()?.join("movies"))).unwrap_or_default()
}

pub fn app_folder() -> PathBuf { folder().join("app") }

fn kind(path: &Path) -> &'static str {
    match path.extension().and_then(|end| end.to_str()).unwrap_or_default() {
        "html" => "text/html; charset=utf-8", "js" => "text/javascript", "css" => "text/css", "json" | "map" => "application/json",
        "wasm" => "application/wasm", "svg" => "image/svg+xml", "png" => "image/png", "jpg" => "image/jpeg", "webp" => "image/webp",
        "ico" => "image/x-icon", "woff2" => "font/woff2", "woff" => "font/woff", "ttf" => "font/ttf", "mp3" => "audio/mpeg",
        _ => "application/octet-stream",
    }
}

/// The files of the Movies app. The browser keeps them and only asks whether they are still the same.
pub async fn files(request: Request) -> Response {
    let wanted = request.uri().path().trim_start_matches('/');
    let wanted = Path::new(if wanted.is_empty() { "index.html" } else { wanted });
    // Only plain names below our folder, nothing like ".." or "C:".
    if !wanted.components().all(|part| matches!(part, Component::Normal(_))) { return StatusCode::NOT_FOUND.into_response(); }
    let path = folder().join("app").join(wanted);
    let Ok(about) = tokio::fs::metadata(&path).await else { return StatusCode::NOT_FOUND.into_response() };
    if !about.is_file() { return StatusCode::NOT_FOUND.into_response(); }
    let changed = about.modified().ok().and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |time| time.as_millis());
    let mark = format!("\"{changed:x}-{:x}\"", about.len());
    let headers = [(header::ETAG, mark.clone()), (header::CACHE_CONTROL, "no-cache".into()), (header::CONTENT_TYPE, kind(&path).into()), (header::X_CONTENT_TYPE_OPTIONS, "nosniff".into())];
    let same = |headers: &HeaderMap| headers.get(header::IF_NONE_MATCH).and_then(|text| text.to_str().ok()).is_some_and(|text| text.contains(&mark));
    if same(request.headers()) { return (StatusCode::NOT_MODIFIED, headers).into_response(); }
    match tokio::fs::read(&path).await {
        Ok(bytes) => (headers, Body::from(bytes)).into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

struct Window { handle: HWND, process: u32, ours: bool }

/// Every main window of the player. One that was closed can still be there, hidden, so hidden ones count too.
fn windows() -> Vec<Window> {
    unsafe extern "system" fn look(window: HWND, list: LPARAM) -> BOOL {
        let mut process = 0;
        GetWindowThreadProcessId(window, Some(&mut process));
        let marked = !GetPropW(window, OURS).is_invalid();
        // Windows puts windows of its own into every program, like the one that shows the typing language. They count as
        // shown, but nobody can ever activate them. The player's own helpers are never shown and cannot be sized.
        let helper = GetWindowLongW(window, GWL_EXSTYLE) as u32 & (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) != 0;
        let main = !helper && (marked || IsWindowVisible(window).as_bool() || GetWindowLongW(window, GWL_STYLE) as u32 & WS_THICKFRAME.0 != 0);
        if main && GetWindow(window, GW_OWNER).is_err() && program(process).is_some_and(|name| name.eq_ignore_ascii_case(PLAYER)) {
            // The mark is gone when the companion was started again. Then the page it was started with tells.
            // A test copy only goes by the page, so it never takes the real one for its own.
            let ours = marked && !cfg!(debug_assertions) || started_with(process).is_some_and(|line| line.contains(&page()));
            (*(list.0 as *mut Vec<Window>)).push(Window { handle: window, process, ours });
        }
        TRUE
    }
    let mut list = vec![];
    unsafe { let _ = EnumWindows(Some(look), LPARAM(&mut list as *mut _ as isize)); }
    list
}

fn program(process: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        let mut text = [0u16; 1024];
        let mut length = text.len() as u32;
        let found = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(text.as_mut_ptr()), &mut length);
        let _ = CloseHandle(handle);
        found.ok()?;
        Path::new(&String::from_utf16_lossy(&text[..length as usize])).file_name()?.to_str().map(Into::into)
    }
}

/// How the player is told which page to show.
fn page() -> String { format!("--webui-url=http://127.0.0.1:{}/", crate::guard::port()) }

/// The command a program was started with.
fn started_with(process: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        // u64 keeps the buffer aligned for the UNICODE_STRING at its start. The text follows right behind it.
        let mut buffer = vec![0u64; 9 * 1024];
        let mut length = 0;
        let answer = NtQueryInformationProcess(handle, ProcessCommandLineInformation, buffer.as_mut_ptr().cast(), (buffer.len() * 8) as u32, &mut length);
        let _ = CloseHandle(handle);
        if answer.is_err() { return None; }
        let text = &*buffer.as_ptr().cast::<UNICODE_STRING>();
        if text.Buffer.is_null() { return None; }
        Some(String::from_utf16_lossy(std::slice::from_raw_parts(text.Buffer.0, text.Length as usize / 2)))
    }
}

fn show(window: HWND) {
    unsafe {
        if IsIconic(window).as_bool() { let _ = ShowWindow(window, SW_RESTORE); }
        if SetForegroundWindow(window).as_bool() { return; }
        // Windows only lets the program with the newest input put a window in front. After a click in the browser that
        // is the browser. An input that does nothing (no movement, no button) hands that right to us.
        SendInput(&[INPUT { r#type: INPUT_MOUSE, ..Default::default() }], size_of::<INPUT>() as i32);
        if SetForegroundWindow(window).as_bool() { return; }
        let _ = FlashWindowEx(&FLASHWINFO { cbSize: size_of::<FLASHWINFO>() as u32, hwnd: window, dwFlags: FLASHW_ALL | FLASHW_TIMERNOFG, uCount: 3, dwTimeout: 0 });
    }
}

/// Our icon and name instead of the player's, on the window, the taskbar and when it gets pinned.
fn dress(window: HWND) -> windows::core::Result<()> {
    let icon = HSTRING::from(folder().join("movies.ico").as_os_str());
    unsafe {
        for (which, size) in [(ICON_SMALL, GetSystemMetrics(SM_CXSMICON)), (ICON_BIG, GetSystemMetrics(SM_CXICON))] {
            if let Ok(image) = LoadImageW(None, &icon, IMAGE_ICON, size, size, LR_LOADFROMFILE) {
                SendMessageTimeoutW(window, WM_SETICON, WPARAM(which as usize), LPARAM(image.0 as isize), SMTO_ABORTIFHUNG, 2000, None);
            }
        }
        let _ = SetPropW(window, OURS, Some(HANDLE(1 as *mut _)));
        let _ = SetWindowTextW(window, &HSTRING::from(NAME));
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let store: IPropertyStore = SHGetPropertyStoreForWindow(window)?;
        let command = format!("\"{}\" --open movies", std::env::current_exe().unwrap_or_default().display());
        store.SetValue(&PKEY_AppUserModel_RelaunchCommand, &PROPVARIANT::from(command.as_str()))?;
        store.SetValue(&PKEY_AppUserModel_RelaunchDisplayNameResource, &PROPVARIANT::from(NAME))?;
        store.SetValue(&PKEY_AppUserModel_RelaunchIconResource, &PROPVARIANT::from(format!("{},0", icon).as_str()))?;
        store.SetValue(&PKEY_AppUserModel_ID, &PROPVARIANT::from("FrostySuite.Movies"))?;
        store.Commit()
    }
}

fn player() -> Option<PathBuf> {
    let home = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Programs");
    ["Stremio", "LNV\\Stremio"].iter().map(|part| home.join(part).join(PLAYER)).find(|path| path.is_file())
}

/// Somebody may be watching: the window is there, also minimized.
pub fn is_open() -> bool { windows().iter().any(|window| window.ours && unsafe { IsWindowVisible(window.handle) }.as_bool()) }

/// The window of Movies and its program.
pub fn window() -> Option<(HWND, u32)> {
    windows().iter().find(|window| window.ours && unsafe { IsWindowVisible(window.handle) }.as_bool()).map(|window| (window.handle, window.process))
}

/// Opens Movies, or brings it to the front when it is open already.
fn open_movies() -> Result<(), String> {
    let open = windows();
    if let Some(window) = open.iter().find(|window| window.ours) {
        if unsafe { IsWindowVisible(window.handle) }.as_bool() {
            let _ = dress(window.handle);
            crate::mini::back(false);
            show(window.handle);
            return Ok(());
        }
        // Closed, but the player only hid it. What is closed stays closed: opening Movies always starts it anew.
        end(window.process);
        return start();
    }
    if let Some(window) = open.first() {
        show(window.handle);
        return Err("The normal Stremio is open. It and Movies use the same player, so close Stremio first and then open Movies again.".into());
    }
    start()
}

/// Only for our own player, and only when nobody can see it any more.
fn end(process: u32) {
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, process) else { return };
        // It may be on its way out by itself.
        if WaitForSingleObject(handle, 1500) != WAIT_OBJECT_0 { let _ = TerminateProcess(handle, 0); let _ = WaitForSingleObject(handle, 5000); }
        let _ = CloseHandle(handle);
    }
}

fn start() -> Result<(), String> {
    let mut child = launch()?;
    let process = child.id();
    let begin = Instant::now();
    let mut dressed = false;
    while begin.elapsed() < Duration::from_secs(20) {
        if let Some(window) = windows().iter().find(|window| window.process == process) {
            // Before it is shown for the first time, so nobody sees another name or icon.
            if !dressed { dress(window.handle).map_err(|error| format!("The window did not take our icon: {error}"))?; dressed = true; }
            if unsafe { IsWindowVisible(window.handle) }.as_bool() { let _ = dress(window.handle); crate::mini::new_window(window.handle); show(window.handle); return Ok(()); }
        }
        if let Ok(Some(status)) = child.try_wait() { return Err(format!("The player closed again right away ({status}).")); }
        std::thread::sleep(Duration::from_millis(15));
    }
    Err("The player started but shows no window.".into())
}

fn launch() -> Result<std::process::Child, String> {
    let player = player().ok_or("Movies needs the Stremio app for Windows on this PC, for its video player. Install it from stremio.com and open Movies again.")?;
    if !folder().join("app").join("index.html").is_file() { return Err("The files of Movies are missing. They belong into the movies folder beside the companion.".into()); }
    Command::new(&player)
        .arg(page())
        .arg("--no-splash")
        // The player gets its updates when the normal Stremio is opened, never in the middle of a film here.
        .arg("--autoupdater-endpoint=http://127.0.0.1:9/")
        .env("WEBVIEW2_USER_DATA_FOLDER", crate::data_dir().join("movies"))
        .current_dir(player.parent().unwrap_or(Path::new("")))
        .creation_flags(DETACHED)
        .spawn().map_err(|error| format!("The player did not start: {error}"))
}

/// A companion that was started again gives an open Movies its name and icon back.
pub fn adopt() {
    std::thread::spawn(|| for window in windows().iter().filter(|window| window.ours) { let _ = dress(window.handle); });
}

/// A friend's link on its way into Movies. Kept only until Movies has started.
static INVITE: Mutex<Option<(Instant, String)>> = Mutex::new(None);
static INVITED: tokio::sync::Notify = tokio::sync::Notify::const_new();
const INVITE_TIME: Duration = Duration::from_secs(60);
/// How long one question waits. Then Movies asks anew, so no connection stays behind for ever.
const ASK_TIME: Duration = Duration::from_secs(240);

fn invite(link: Option<String>) {
    *INVITE.lock().unwrap_or_else(|error| error.into_inner()) = link.map(|link| (Instant::now(), link));
}

fn take_invite() -> Option<String> {
    let (at, link) = INVITE.lock().unwrap_or_else(|error| error.into_inner()).take()?;
    (at.elapsed() < INVITE_TIME).then_some(link)
}

#[derive(Deserialize)]
struct Join { link: String }

/// Movies looks closer before it connects. This only keeps it from being opened for nothing.
fn is_invite(link: &str) -> bool {
    link.len() <= 200 && !link.contains(char::is_whitespace) && (link.starts_with("https://") || link.starts_with("http://"))
        && link.split_once('#').is_some_and(|(_, code)| (12..=20).contains(&code.len()))
}

pub async fn open_now() -> Response {
    match tokio::task::spawn_blocking(open_movies).await {
        Ok(Ok(())) => StatusCode::NO_CONTENT.into_response(),
        Ok(Err(text)) => (StatusCode::CONFLICT, text).into_response(),
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "Movies could not be opened.").into_response(),
    }
}

async fn join(Json(Join { link }): Json<Join>) -> Response {
    if !is_invite(&link) { return (StatusCode::BAD_REQUEST, "That is not a link to watch together.").into_response(); }
    invite(Some(link));
    INVITED.notify_waiters();
    let answer = open_now().await;
    if !answer.status().is_success() { invite(None); }
    answer
}

/// Movies waits here for a link, which costs nothing while none comes.
async fn next_invite() -> Response {
    let end = tokio::time::Instant::now() + ASK_TIME;
    loop {
        // Listens before it looks, so a link that comes in between is not missed.
        let mut news = std::pin::pin!(INVITED.notified());
        news.as_mut().enable();
        if let Some(link) = take_invite() { return Json(serde_json::json!({ "link": link })).into_response(); }
        if tokio::time::timeout_at(end, news).await.is_err() { return StatusCode::NO_CONTENT.into_response(); }
    }
}

/// The page a friend's "Watch along" leads to.
pub fn door() -> Router {
    fn page(kind: &'static str, text: &'static str) -> Response {
        let rules = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
        ([(header::CONTENT_TYPE, kind), (header::CONTENT_SECURITY_POLICY, rules), (header::X_CONTENT_TYPE_OPTIONS, "nosniff"), (header::REFERRER_POLICY, "no-referrer"), (header::CACHE_CONTROL, "no-store")], text).into_response()
    }
    Router::new()
        .route(crate::guard::DOOR, get(|| async { page("text/html; charset=utf-8", include_str!("join.html")) }))
        .route("/join.js", get(|| async { page("text/javascript", include_str!("join.js")) }))
        .route("/join.css", get(|| async { page("text/css", include_str!("link/page.css")) }))
}

pub fn routes() -> Router {
    Router::new().route("/movies/join", post(join)).route("/movies/invite", get(next_invite)).route("/movies/open", post(open_now))
}

/// From the tray.
pub fn open_from_tray() { std::thread::spawn(|| if let Err(text) = open_movies() { say(&text); }); }

fn say(text: &str) { unsafe { MessageBoxW(None, &HSTRING::from(text), w!("Movies"), MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND); } }

fn connect() -> Option<TcpStream> {
    TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], crate::guard::port())), Duration::from_millis(300)).ok()
}

/// What a double click runs: wakes the companion when it sleeps and asks it to open the app.
/// The companion stays, because the icon on the window belongs to whoever gave it.
pub fn command_line() -> bool {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let result = match words.first().map(String::as_str) {
        Some("--open") => ask("/apps/movies/open", ""),
        // From a link in the browser, see scheme.rs.
        Some("--join") => match words.get(1).and_then(|address| crate::scheme::invitation(address)).filter(|link| is_invite(link)) {
            Some(link) => ask("/apps/movies/join", &serde_json::json!({ "link": link }).to_string()),
            None => Err("That is not a link to watch together.".into()),
        },
        _ => return false,
    };
    if let Err(text) = result { say(&text); }
    true
}

fn ask(path: &str, body: &str) -> Result<(), String> {
    let missing = || "The companion did not start. Try again, or restart the PC if it keeps happening.".to_string();
    let mut stream = connect();
    if stream.is_none() {
        std::env::current_exe().and_then(|exe| Command::new(exe).creation_flags(DETACHED).spawn()).map_err(|_| missing())?;
        let begin = Instant::now();
        while stream.is_none() && begin.elapsed() < Duration::from_secs(15) { std::thread::sleep(Duration::from_millis(20)); stream = connect(); }
    }
    let mut stream = stream.ok_or_else(missing)?;
    // Only the program somebody just clicked may put a window in front, so it passes that on.
    unsafe { let _ = AllowSetForegroundWindow(ASFW_ANY); }
    let host = format!("127.0.0.1:{}", crate::guard::port());
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    write!(stream, "POST {path} HTTP/1.1\r\nHost: {host}\r\nOrigin: http://127.0.0.1:4795\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).map_err(|_| missing())?;
    let mut answer = String::new();
    stream.read_to_string(&mut answer).map_err(|_| missing())?;
    if answer.starts_with("HTTP/1.1 204") { return Ok(()); }
    Err(answer.split_once("\r\n\r\n").map(|(_, text)| text.trim().to_string()).filter(|text| !text.is_empty()).unwrap_or_else(missing))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn an_invitation_reaches_movies_once() {
        for bad in ["", "https://example.com", "ftp://a#abcd-abcd-abcd", "http://10.0.0.2:4900/#short", "http://10.0.0.2/ #abcd-abcd-abcd"] { assert!(!is_invite(bad), "{bad}"); }
        let link = "https://two-words.trycloudflare.com/#abcd-abcd-abcd";
        assert!(is_invite(link));
        // Movies already waits.
        let waiting = tokio::spawn(next_invite());
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(!waiting.is_finished());
        invite(Some(link.into()));
        INVITED.notify_waiters();
        assert_eq!(tokio::time::timeout(Duration::from_secs(1), waiting).await.unwrap().unwrap().status(), StatusCode::OK);
        assert!(take_invite().is_none());
        // Movies only starts now.
        invite(Some(link.into()));
        assert_eq!(next_invite().await.status(), StatusCode::OK);
    }

    #[test]
    fn reads_how_a_program_was_started() {
        let line = started_with(std::process::id()).unwrap();
        assert!(line.contains("frosty_companion"), "{line}");
        assert_eq!(started_with(0), None);
    }

    #[tokio::test]
    async fn only_files_of_the_app() {
        let base = std::env::temp_dir().join("frosty-movies-test");
        std::fs::create_dir_all(base.join("app")).unwrap();
        std::fs::write(base.join("app/index.html"), "hi").unwrap();
        std::fs::write(base.join("secret.txt"), "no").unwrap();
        std::env::set_var("FROSTY_MOVIES", &base);
        let get = |path: &str, mark: Option<String>| {
            let mut request = axum::http::Request::builder().uri(path);
            if let Some(mark) = mark { request = request.header("if-none-match", mark); }
            files(request.body(Body::empty()).unwrap())
        };
        let home = get("/", None).await;
        assert_eq!(home.status(), 200);
        let mark = home.headers()["etag"].to_str().unwrap().to_string();
        assert_eq!(get("/index.html", Some(mark)).await.status(), 304);
        for path in ["/../secret.txt", "/..%2Fsecret.txt", "/app/../../secret.txt", "/C:/Windows/win.ini", "//server/x", "/nothing.js"] {
            assert_eq!(get(path, None).await.status(), 404, "{path}");
        }
        std::fs::remove_dir_all(base).unwrap();
    }
}
