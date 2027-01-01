//! The film small: as a picture in a corner of Movies, or as a window of its own over everything else ("pinned").
//! The player can do neither by itself, so both are done to its window from outside. They only last while the
//! page stays connected, and how the window was before is on disk, so it always gets its old place back.
use crate::apps;
use axum::{extract::{ws::{Message, WebSocket}, WebSocketUpgrade}, response::Response, routing::get, Router};
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, sync::{atomic::{AtomicUsize, Ordering}, LazyLock, Mutex, MutexGuard}, time::Duration};
use tokio::sync::broadcast;
use windows::core::w;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DEFAULT, DWMWCP_ROUND, DWM_WINDOW_CORNER_PREFERENCE};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MapWindowPoints, MonitorFromRect, RedrawWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST, RDW_INTERNALPAINT};
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
use windows::Win32::UI::WindowsAndMessaging::*;

/// The page reconnects within 8 seconds. Gone for longer means closed or crashed.
const GONE: Duration = Duration::from_secs(10);
const NARROWEST: i32 = 240;
/// Free space between a new small window and the corner of the screen.
const GAP: i32 = 24;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
struct Place { x: i32, y: i32, width: i32, height: i32 }

/// The window before it was pinned.
#[derive(Serialize, Deserialize, Clone, Debug)]
struct Before { window: isize, process: u32, style: i32, top: bool, place: Place }

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
#[serde(default)]
struct Saved {
    /// Only filled while the film is pinned.
    before: Option<Before>,
    /// Where somebody put the small window last time.
    small: Option<Place>,
}

struct State { saved: Saved, ratio: f64, window: isize, picture: Option<Place>, keeping: bool }

static STATE: LazyLock<Mutex<State>> = LazyLock::new(|| {
    let saved = std::fs::read(file()).ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default();
    Mutex::new(State { saved, ratio: 16.0 / 9.0, window: 0, picture: None, keeping: false })
});
static WATCHERS: AtomicUsize = AtomicUsize::new(0);
static NEWS: LazyLock<broadcast::Sender<()>> = LazyLock::new(|| broadcast::channel(8).0);

fn state() -> MutexGuard<'static, State> { STATE.lock().unwrap_or_else(|error| error.into_inner()) }
fn file() -> PathBuf { crate::data_dir().join("pinned.json") }
fn save(saved: &Saved) -> std::io::Result<()> {
    let new = file().with_extension("new");
    std::fs::write(&new, serde_json::to_vec_pretty(saved)?)?;
    std::fs::rename(new, file())
}

fn handle(window: isize) -> HWND { HWND(window as *mut _) }

impl Place {
    fn of(rect: RECT) -> Self { Place { x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top } }
    fn rect(&self) -> RECT { RECT { left: self.x, top: self.y, right: self.x + self.width, bottom: self.y + self.height } }

    fn shaped(self, ratio: f64) -> Self { Place { height: (self.width as f64 / ratio).round() as i32, ..self } }

    /// Moved as little as possible, so that all of it can be seen. A screen may be gone since last time.
    fn inside(self, area: Place) -> Self {
        let (width, height) = (self.width.min(area.width), self.height.min(area.height));
        Place { x: self.x.clamp(area.x, area.x + area.width - width), y: self.y.clamp(area.y, area.y + area.height - height), width, height }
    }

    /// Pulled at a side or a corner (-1, 0 or 1 for each direction). The shape of the film stays, and so does the opposite side.
    fn pulled(self, (left, top): (i32, i32), (by_x, by_y): (i32, i32), ratio: f64) -> Self {
        let wide = self.width + left * by_x;
        let high = ((self.height + top * by_y) as f64 * ratio).round() as i32;
        let width = (if left == 0 { high } else if top == 0 { wide } else { wide.max(high) }).max(NARROWEST);
        let new = Place { width, ..self }.shaped(ratio);
        Place { x: if left < 0 { self.x + self.width - new.width } else { self.x }, y: if top < 0 { self.y + self.height - new.height } else { self.y }, ..new }
    }
}

fn place_of(window: HWND) -> Option<Place> {
    let mut rect = RECT::default();
    unsafe { GetWindowRect(window, &mut rect) }.ok().map(|_| Place::of(rect))
}

/// The screen a place is on, or the nearest one. Without the taskbar if wanted.
fn screen(place: Place, free: bool) -> Place {
    let mut about = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    unsafe { let _ = GetMonitorInfoW(MonitorFromRect(&place.rect(), MONITOR_DEFAULTTONEAREST), &mut about); }
    Place::of(if free { about.rcWork } else { about.rcMonitor })
}

/// Gives the player's window another place.
unsafe fn resize(window: HWND, after: Option<HWND>, place: Place, more: SET_WINDOW_POS_FLAGS) {
    put(window, after, place, more);
    // The player only fits the page to its window when it paints, and a window that got smaller has nothing new to paint.
    let _ = RedrawWindow(Some(window), None, None, RDW_INTERNALPAINT);
}

/// Without asking the player first: it wants to be at least 1000 wide. And without the hidden windows that belong to
/// the player's own: together with them Windows did not put it on top the first time.
unsafe fn put(window: HWND, after: Option<HWND>, place: Place, more: SET_WINDOW_POS_FLAGS) {
    let order = if after.is_some() { SET_WINDOW_POS_FLAGS(0) } else { SWP_NOZORDER };
    let _ = SetWindowPos(window, after, place.x, place.y, place.width, place.height, SWP_NOACTIVATE | SWP_NOSENDCHANGING | SWP_NOOWNERZORDER | order | more);
}

unsafe fn corners(window: HWND, how: DWM_WINDOW_CORNER_PREFERENCE) {
    let _ = DwmSetWindowAttribute(window, DWMWA_WINDOW_CORNER_PREFERENCE, (&how as *const DWM_WINDOW_CORNER_PREFERENCE).cast(), size_of_val(&how) as u32);
}

fn same_window(before: &Before) -> bool {
    let mut process = 0;
    unsafe { GetWindowThreadProcessId(handle(before.window), Some(&mut process)); }
    process == before.process && process != 0
}

fn pinned(state: &State) -> bool { state.saved.before.as_ref().is_some_and(same_window) }

fn pin(ratio: f64) {
    let mut state = state();
    state.ratio = if ratio.is_finite() { ratio.clamp(0.5, 4.0) } else { 16.0 / 9.0 };
    if pinned(&state) { return; }
    let Some((window, process)) = apps::window() else { return };
    let Some(place) = place_of(window) else { return };
    unsafe {
        if IsIconic(window).as_bool() { return; }
        let style = GetWindowLongW(window, GWL_STYLE);
        let top = GetWindowLongW(window, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0;
        state.saved.before = Some(Before { window: window.0 as isize, process, style, top, place });
        // Without the note nobody could put the window back after a crash, so then it stays as it is.
        if save(&state.saved).is_err() { state.saved.before = None; return; }
        let small = state.saved.small.map(|small| small.shaped(state.ratio).inside(screen(small, false))).unwrap_or_else(|| {
            let area = screen(place, true);
            let small = Place { width: (area.width / 4).max(NARROWEST), ..area }.shaped(state.ratio);
            Place { x: area.x + area.width - small.width - GAP, y: area.y + area.height - small.height - GAP, ..small }
        });
        // A maximized window keeps that mark: then Windows goes on knowing its size from before by itself.
        let frame = WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;
        SetWindowLongW(window, GWL_STYLE, (style as u32 & !frame.0 | WS_POPUP.0) as i32);
        corners(window, DWMWCP_ROUND);
        resize(window, Some(HWND_TOPMOST), small, SWP_FRAMECHANGED);
    }
}

/// The window as it was. `quiet` when nobody asked for it: then it goes behind whatever the person is doing.
pub fn back(quiet: bool) {
    let mut state = state();
    if !pinned(&state) { return; }
    let Some(before) = state.saved.before.take() else { return };
    let window = handle(before.window);
    unsafe {
        state.saved.small = place_of(window);
        let shown = GetWindowLongW(window, GWL_STYLE) as u32 & WS_VISIBLE.0;
        SetWindowLongW(window, GWL_STYLE, (before.style as u32 & !WS_VISIBLE.0 | shown) as i32);
        corners(window, DWMWCP_DEFAULT);
        let after = if before.top { HWND_TOPMOST } else if quiet && GetForegroundWindow() != window { HWND_BOTTOM } else { HWND_NOTOPMOST };
        resize(window, Some(after), on_a_screen(before.place), SWP_FRAMECHANGED);
    }
    let _ = save(&state.saved);
    drop(state);
    let _ = NEWS.send(());
}

/// The frame of a window may reach over the edge of the screen. Only one that nobody could see any more is moved.
fn on_a_screen(place: Place) -> Place {
    let area = screen(place, false);
    let seen = place.x < area.x + area.width && place.x + place.width > area.x && place.y < area.y + area.height && place.y + place.height > area.y;
    if seen { place } else { place.inside(area) }
}

/// Closed while it was pinned: the player then remembers the small window. A new one gets the old place instead.
pub fn new_window(window: HWND) {
    let mut state = state();
    let Some(before) = state.saved.before.take_if(|before| !same_window(before)) else { return };
    let _ = save(&state.saved);
    let own = before.style as u32 & WS_CAPTION.0 == WS_CAPTION.0 && before.style as u32 & WS_MAXIMIZE.0 == 0;
    // Full screen and maximized it never remembers the small one.
    if own && !unsafe { IsZoomed(window) }.as_bool() {
        unsafe {
            resize(window, None, on_a_screen(before.place), SET_WINDOW_POS_FLAGS(0));
            // The player writes its place down when somebody is done moving it. Otherwise a crash would bring the small one back.
            let _ = PostMessageW(Some(window), WM_EXITSIZEMOVE, WPARAM(0), LPARAM(0));
        }
    }
}

/// Where the mouse is, as long as its button is held.
fn held() -> Option<(i32, i32)> {
    unsafe {
        let button = if GetSystemMetrics(SM_SWAPBUTTON) != 0 { VK_RBUTTON } else { VK_LBUTTON };
        let mut point = POINT::default();
        (GetAsyncKeyState(button.0.into()) < 0 && GetCursorPos(&mut point).is_ok()).then_some((point.x, point.y))
    }
}

/// The small window follows the mouse, or its side does.
fn grab(side: (i32, i32), mouse: impl Fn() -> Option<(i32, i32)>) {
    let (window, ratio) = { let state = state(); if !pinned(&state) { return; } (state.saved.before.as_ref().map_or(0, |before| before.window), state.ratio) };
    let (Some(from), Some(start)) = (place_of(handle(window)), mouse()) else { return };
    let mut last = from;
    while let Some(now) = mouse() {
        let by = (now.0 - start.0, now.1 - start.1);
        let place = if side == (0, 0) { Place { x: from.x + by.0, y: from.y + by.1, ..from } } else { from.pulled(side, by, ratio) };
        if place != last {
            // Brought back meanwhile, for example with a double click on the icon of Movies.
            if !pinned(&state()) { return; }
            unsafe { resize(handle(window), None, place, SWP_ASYNCWINDOWPOS); }
            last = place;
        }
        std::thread::sleep(Duration::from_millis(8));
    }
}

/// The player's picture is a window inside its window. Here it gets its corner, or all of it again.
fn fit() {
    let (window, picture) = { let state = state(); (handle(state.window), state.picture) };
    unsafe {
        let Ok(film) = FindWindowExW(Some(window), None, w!("mpv"), None) else { return };
        let mut all = RECT::default();
        if GetClientRect(window, &mut all).is_err() { return; }
        let wanted = picture.unwrap_or(Place::of(all));
        let Some(now) = place_of(film) else { return };
        let mut corner = [POINT { x: now.x, y: now.y }];
        MapWindowPoints(None, Some(window), &mut corner);
        if (Place { x: corner[0].x, y: corner[0].y, ..now }) != wanted { put(film, None, wanted, SWP_ASYNCWINDOWPOS); }
    }
}

fn picture(place: Option<Place>) {
    let place = place.filter(|place| place.width > 0 && place.height > 0);
    let mut state = state();
    if place.is_some() || state.window == 0 {
        let Some((window, process)) = apps::window() else { return };
        state.window = window.0 as isize;
        if place.is_some() && !std::mem::replace(&mut state.keeping, true) { std::thread::spawn(move || keep(process)); }
    }
    state.picture = place;
    drop(state);
    fit();
}

/// Whatever happens to its window, the player makes the picture as large as that again. So it is put back each time.
fn keep(process: u32) {
    unsafe extern "system" fn moved(_: HWINEVENTHOOK, _: u32, window: HWND, object: i32, _: i32, _: u32, _: u32) {
        if object == OBJID_WINDOW.0 && !window.is_invalid() { fit(); }
    }
    unsafe {
        let hook = SetWinEventHook(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE, None, Some(moved), process, 0, WINEVENT_OUTOFCONTEXT);
        // The next film gets a new picture window, which does not count as moved.
        let timer = SetTimer(None, 0, 200, None);
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
            if message.message == WM_TIMER {
                { let mut state = state(); if state.picture.is_none() { state.keeping = false; break; } }
                fit();
            }
            DispatchMessageW(&message);
        }
        let _ = KillTimer(None, timer);
        let _ = UnhookWinEvent(hook);
    }
}

#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "lowercase")]
enum Wish {
    /// In pixels of the window. Nothing means the whole window.
    Picture { place: Option<Place> },
    Pin { ratio: f64 },
    Back { #[serde(default)] quiet: bool },
    Grab { x: i32, y: i32 },
}

fn grant(wish: Wish) {
    match wish {
        Wish::Picture { place } => picture(place),
        Wish::Pin { ratio } => pin(ratio),
        Wish::Back { quiet } => back(quiet),
        Wish::Grab { x, y } => { std::thread::spawn(move || grab((x.signum(), y.signum()), held)); }
    }
}

async fn hold(upgrade: WebSocketUpgrade) -> Response { upgrade.max_message_size(1024).on_upgrade(watch) }

/// Open as long as a film is on in Movies. Tells the page whenever the window was pinned or came back.
async fn watch(mut socket: WebSocket) {
    WATCHERS.fetch_add(1, Ordering::SeqCst);
    let mut news = NEWS.subscribe();
    loop {
        let text = serde_json::json!({ "pinned": pinned(&state()) }).to_string();
        if socket.send(Message::Text(text.into())).await.is_err() { break; }
        tokio::select! {
            message = socket.recv() => match message {
                Some(Ok(Message::Text(text))) => if let Ok(wish) = serde_json::from_str(&text) { let _ = tokio::task::spawn_blocking(move || grant(wish)).await; },
                Some(Ok(_)) => {}
                _ => break,
            },
            _ = news.recv() => {}
        }
    }
    if WATCHERS.fetch_sub(1, Ordering::SeqCst) == 1 { end_if_alone(); }
}

fn end_if_alone() {
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(GONE).await;
        if WATCHERS.load(Ordering::SeqCst) == 0 { let _ = tokio::task::spawn_blocking(|| { if state().picture.is_some() { picture(None); } back(true); }).await; }
    });
}

/// A companion that was started again finds the window still pinned. If the film still plays, its page comes back too.
pub fn start() { if pinned(&state()) { end_if_alone(); } }

pub fn routes() -> Router { Router::new().route("/hold", get(hold)) }

#[cfg(test)]
mod tests {
    use super::*;

    const FILM: Place = Place { x: 1000, y: 500, width: 480, height: 270 };

    #[test]
    fn a_pulled_window_keeps_its_shape_and_its_other_side() {
        let ratio = 16.0 / 9.0;
        assert_eq!(FILM.pulled((1, 1), (160, 0), ratio), Place { width: 640, height: 360, ..FILM });
        assert_eq!(FILM.pulled((-1, -1), (-160, 0), ratio), Place { x: 840, y: 410, width: 640, height: 360 });
        assert_eq!(FILM.pulled((0, -1), (0, -90), ratio), Place { y: 410, width: 640, height: 360, ..FILM });
        assert_eq!(FILM.pulled((-1, 0), (2000, 0), ratio), Place { x: 1240, width: NARROWEST, height: 135, ..FILM });
    }

    #[test]
    fn a_small_window_is_never_out_of_sight() {
        let screen = Place { x: 0, y: 0, width: 1920, height: 1080 };
        assert_eq!(FILM.inside(screen), FILM);
        assert_eq!(Place { x: 3000, y: -50, ..FILM }.inside(screen), Place { x: 1440, y: 0, ..FILM });
        assert_eq!(Place { width: 4000, height: 2250, ..FILM }.inside(screen), screen);
    }

    /// With a window nobody sees and a mouse that is only a list of places.
    #[test]
    fn a_held_window_follows_the_mouse() {
        unsafe {
            let window = CreateWindowExW(WS_EX_NOACTIVATE, w!("Static"), None, WS_POPUP, FILM.x, FILM.y, FILM.width, FILM.height, None, None, None, None).unwrap();
            state().saved.before = Some(Before { window: window.0 as isize, process: std::process::id(), style: 0, top: false, place: FILM });
            let drag = |side, path: &[(i32, i32)]| {
                let step = std::cell::Cell::new(0);
                grab(side, || { let at = step.replace(step.get() + 1); path.get(at).copied() });
                place_of(window).unwrap()
            };
            assert_eq!(drag((0, 0), &[(50, 50), (60, 50), (-50, 20)]), Place { x: 900, y: 470, ..FILM });
            assert_eq!(drag((1, 1), &[(0, 0), (160, 10)]), Place { x: 900, y: 470, width: 640, height: 360 });
            assert_eq!(drag((0, 0), &[]), Place { x: 900, y: 470, width: 640, height: 360 });
            state().saved.before = None;
            assert_eq!(drag((0, 0), &[(0, 0), (99, 99)]), Place { x: 900, y: 470, width: 640, height: 360 });
            let _ = DestroyWindow(window);
        }
    }

    #[test]
    fn understands_the_page() {
        assert!(matches!(serde_json::from_str(r#"{"do":"picture"}"#), Ok(Wish::Picture { place: None })));
        assert!(matches!(serde_json::from_str(r#"{"do":"back"}"#), Ok(Wish::Back { quiet: false })));
        assert!(matches!(serde_json::from_str(r#"{"do":"grab","x":-1,"y":0}"#), Ok(Wish::Grab { x: -1, y: 0 })));
        assert!(serde_json::from_str::<Wish>(r#"{"do":"else"}"#).is_err());
    }
}
