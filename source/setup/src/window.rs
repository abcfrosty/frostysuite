//! The window, and what its buttons may ask for.
use crate::{apps::{self, Kind, APPS}, net::STOP, places, release::SELF, running, shell, state::{self, Installed}, work};
use serde::Serialize;
use std::{collections::BTreeMap, sync::atomic::{AtomicBool, Ordering}, time::Duration};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use windows::core::{w, HSTRING};
use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HANDLE, HWND};
use windows::Win32::System::Threading::CreateMutexW;
use windows::Win32::UI::WindowsAndMessaging::*;

const CLASS: &str = "FrostysuiteWindow";
static CHOSEN: AtomicBool = AtomicBool::new(false);
static CLOSING: AtomicBool = AtomicBool::new(false);
/// Set when Windows' list of apps sent somebody here to uninstall.
static LEAVING: AtomicBool = AtomicBool::new(false);

/// The other program it works with.
#[derive(Serialize)]
struct Need { name: &'static str, text: &'static str, missing: bool }
#[derive(Serialize)]
struct Card {
    id: &'static str, name: &'static str, line: &'static str, tint: &'static str,
    /// Looks after its own updates and removal.
    own: bool,
    installed: bool, version: Option<String>, update: Option<String>,
    size: Option<u64>, can_add: bool, why: Option<String>,
    note: Option<String>, bad: bool,
    need: Option<Need>,
    /// Installed, but files are missing.
    broken: bool,
    /// How it is now, or what is ticked before it is there.
    choice: work::Choice,
    /// Why it may want to start with Windows. Empty when that makes no sense for it.
    startup: Option<&'static str>,
}
#[derive(Serialize)]
struct View {
    here: bool, version: String, update: Option<String>, restart: bool, checked: u64, looking: bool, trouble: Option<String>,
    busy: Option<String>, at: Option<String>, part: f64, share: f64, stop: bool, helping: bool, turn: bool, leaving: bool, note: Option<String>, bad: bool, folder: Option<String>, whole_folder: String, apps: Vec<Card>,
}

#[tauri::command(async)]
fn view() -> View {
    let places = places::get();
    let here = Installed::load(&places.root);
    let update = work::self_update().map(|offer| offer.version);
    if let Some(window) = window() { unsafe { if RemovePropW(window, w!("FrostyLeave")).is_ok_and(|mark| !mark.is_invalid()) { LEAVING.store(true, Ordering::SeqCst); } } }
    let status = work::status();
    let cards = APPS.iter().map(|app| {
        let own = work::own_installed(app);
        let part = here.apps.get(app.id);
        let is_own = matches!(app.kind, Kind::Own { .. });
        let offer = status.offers.get(app.id);
        let fresh = offer.and_then(|offer| offer.as_ref().ok());
        let version = part.map(|part| part.version.clone()).or_else(|| own.as_ref().and_then(|path| shell::version_of(path)));
        let installed = part.is_some() || own.is_some();
        let (note, bad) = status.notes.get(app.id).cloned().map_or((None, false), |(text, bad)| (Some(text), bad));
        Card {
            id: app.id, name: app.name, line: app.line, tint: app.tint, own: is_own, installed,
            update: fresh.filter(|offer| !is_own && part.is_some_and(|part| state::newer(&offer.version, &part.version))).map(|offer| offer.version.clone()),
            version: version.or_else(|| fresh.filter(|_| !installed).map(|offer| offer.version.clone())),
            size: fresh.map(|offer| offer.asset.size), can_add: fresh.is_some(), why: offer.and_then(|offer| offer.as_ref().err().cloned()),
            note: note.filter(|_| !(is_own && installed && !bad)), bad,
            broken: part.is_some() && !work::whole(app),
            choice: if installed { work::Choice::now(app) } else { work::Choice::first(app) }, startup: app.startup.as_ref().map(|startup| startup.why),
            need: app.need.as_ref().map(|need| Need { name: need.name, text: need.text, missing: work::need_missing(app) }),
        }
    }).collect();
    let (note, bad) = status.notes.get(SELF).cloned().map_or((None, false), |(text, bad)| (Some(text), bad));
    View {
        here: here.suite.is_some() && places.exe().is_file(), version: here.suite.unwrap_or(crate::version().into()), update, restart: status.restart, checked: here.checked,
        looking: status.looking, trouble: status.trouble.clone(), busy: status.busy.clone(), at: status.busy.as_ref().map(|_| status.app.clone()),
        part: if status.total == 0 { 0.0 } else { (status.done as f64 / status.total as f64).min(1.0) }, share: if status.span == 0 { 0.0 } else { (status.done.saturating_sub(status.from) as f64 / status.span as f64).min(1.0) }, stop: status.stop, helping: status.helping, turn: status.turn, leaving: LEAVING.load(Ordering::SeqCst), note, bad, apps: cards,
        // Only the end of it, the whole path is under the mouse.
        folder: CHOSEN.load(Ordering::SeqCst).then(|| { let parts: Vec<String> = places.root.iter().map(|part| part.to_string_lossy().into_owned()).filter(|part| part != "\\").collect(); parts[parts.len().saturating_sub(2)..].join(" \u{203a} ") }), whole_folder: places.root.display().to_string(),
    }
}

/// Does one thing at a time, beside the window.
fn job(app: AppHandle, text: &str, work: impl FnOnce() + Send + 'static) -> bool {
    { let mut status = work::status(); if status.busy.is_some() { return false; } status.busy = Some(text.into()); status.stop = false; status.done = 0; status.total = 0; status.span = 0; status.app.clear(); status.notes.remove(SELF); }
    STOP.store(false, Ordering::SeqCst);
    std::thread::spawn(move || {
        match work::lock(Duration::from_secs(120)) {
            Some(_lock) => work(),
            None => { work::status().notes.insert(SELF.into(), ("Another copy of Frostysuite is still at work, or its folder cannot be written. Try again in a minute.".into(), true)); }
        }
        { let mut status = work::status(); status.busy = None; status.stop = false; }
        if CLOSING.load(Ordering::SeqCst) { app.exit(0); }
    });
    true
}

fn failed(id: &str, result: Result<(), String>) { if let Err(text) = result { work::status().notes.insert(id.into(), (text, true)); } }

#[tauri::command(async)]
fn look() { work::look(); }
#[tauri::command(async)]
fn install(app: AppHandle, ids: Vec<String>, choices: BTreeMap<String, work::Choice>, all: bool) -> bool { job(app, "Getting ready", move || {
    let (packs, own): (Vec<_>, Vec<_>) = ids.into_iter().partition(|id| apps::find(id).is_some_and(|app| matches!(app.kind, Kind::Pack { .. })));
    work::install(&packs, all, &choices);
    if STOP.load(Ordering::SeqCst) { return; }
    // Then what they need. An app with its own installer starts right away, so it has to find that there already.
    for app in packs.iter().chain(&own).filter_map(|id| apps::find(id)).filter(|app| app.need.as_ref().is_some_and(|need| need.setup.is_some()) && (matches!(app.kind, Kind::Own { .. }) || work::installed(app))) {
        work::help(app);
        if CLOSING.load(Ordering::SeqCst) { return; }
        // "Skip" is only about this one.
        STOP.store(false, Ordering::SeqCst);
    }
    if !own.is_empty() { work::install(&own, false, &choices); }
}) }
#[tauri::command(async)]
fn remove(app: AppHandle, id: String) -> bool { work::status().notes.remove(&id); job(app, "Getting ready", move || { let result = work::remove(&id); failed(&id, result) }) }
#[tauri::command(async)]
fn choose(app: AppHandle, id: String, choice: work::Choice) -> bool {
    work::status().notes.remove(&id);
    job(app, "Changing it", move || if let Some(app) = apps::find(&id) { failed(&id, work::choose(app, choice)) })
}
/// Another folder for everything. Only before the first installation.
#[tauri::command(async)]
fn folder(window: WebviewWindow) {
    if work::status().busy.is_some() { return; }
    let Some(picked) = shell::pick_folder(window.hwnd().ok().map(|window| window.0 as isize)) else { return };
    match places::choose(&picked) {
        Ok(()) => { CHOSEN.store(true, Ordering::SeqCst); work::status().notes.remove(SELF); }
        Err(text) => { work::status().notes.insert(SELF.into(), (text, true)); }
    }
}
#[tauri::command(async)]
fn stop() { STOP.store(true, Ordering::SeqCst); }
#[tauri::command(async)]
fn stay() { LEAVING.store(false, Ordering::SeqCst); }
/// Says whether everything is gone.
#[tauri::command(async)]
fn leave(app: AppHandle, personal: bool) -> bool { job(app, "Getting ready", move || failed(SELF, work::remove_all(personal))) }

#[tauri::command(async)]
fn open(id: String) {
    let Some(app) = apps::find(&id) else { return };
    let (program, words) = match &app.kind {
        Kind::Pack { program, words, .. } => (places::get().root.join(program), *words),
        Kind::Own { .. } => match work::own_installed(app) { Some(path) => (path, ""), None => return },
    };
    unsafe { let _ = AllowSetForegroundWindow(ASFW_ANY); }
    let start = running::begin(&program, &words.split_whitespace().collect::<Vec<_>>());
    match start {
        Ok(_) => { work::status().notes.remove(&id); }
        Err(_) => { work::status().notes.insert(id, (format!("{} did not start. Remove it, then add it again.", app.name), true)); }
    }
}

/// Gets the other program an app needs. The address is ours, the window only names the app.
#[tauri::command(async)]
fn page(app: AppHandle, id: String) {
    let Some(wanted) = apps::find(&id) else { return };
    match wanted.need.as_ref() {
        Some(need) if need.setup.is_none() => shell::page(need.page),
        Some(_) => { job(app, "Getting ready", move || work::help(wanted)); }
        None => {}
    }
}

#[tauri::command(async)]
fn again(app: AppHandle) {
    let _ = running::begin(&places::get().exe(), &["--after", &std::process::id().to_string()]);
    app.exit(0);
}
#[tauri::command(async)]
fn ready(window: WebviewWindow) { let _ = window.show(); let _ = window.set_focus(); }
#[tauri::command(async)]
fn minimize(window: WebviewWindow) { let _ = window.minimize(); }
#[tauri::command(async)]
fn close(window: WebviewWindow) { let _ = window.close(); }

fn window() -> Option<HWND> { unsafe { FindWindowW(&HSTRING::from(CLASS), None).ok().filter(|window| !window.is_invalid()) } }

/// True when this is the only window. Otherwise the open one comes to the front.
fn alone(leaving: bool) -> bool {
    unsafe {
        // Never closed on purpose: Windows does that when the program ends.
        let held = CreateMutexW(None, false, &HSTRING::from(format!("Local\\Frostysuite-{}", places::get().key)));
        if held.is_err() || GetLastError() != ERROR_ALREADY_EXISTS { return true; }
        for _ in 0..50 {
            if let Some(window) = window() {
                if leaving { let _ = SetPropW(window, w!("FrostyLeave"), Some(HANDLE(1 as *mut _))); }
                let _ = ShowWindow(window, SW_SHOWNORMAL);
                let _ = SetForegroundWindow(window);
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        false
    }
}

/// A download that is started again hands over to the installed one, a newer one takes its place first.
fn hand_over(leaving: bool) -> bool {
    let places = places::get();
    let Ok(me) = std::env::current_exe() else { return false };
    let Some(here) = Installed::load(&places.root).suite.filter(|_| places.exe().is_file()) else { return false };
    if running::same(&me, &places.exe()) { return false; }
    if state::newer(crate::version(), &here) {
        let Some(_lock) = work::lock(Duration::from_secs(10)) else { return false };
        if work::recover().and_then(|_| work::settle()).is_err() { return false; }
    }
    unsafe { let _ = AllowSetForegroundWindow(ASFW_ANY); }
    running::begin(&places.exe(), if leaving { &["--uninstall"] } else { &[] }).is_ok()
}

pub fn run(leaving: bool) {
    if hand_over(leaving) || !alone(leaving) { return; }
    LEAVING.store(leaving, Ordering::SeqCst);
    let places = places::get();
    let temporary = places::test("BASE").map_or_else(std::env::temp_dir, Into::into).join("Frostysuite-window");
    let installed = places.exe().is_file() && std::env::current_exe().is_ok_and(|me| running::same(&me, &places.exe()));
    if tauri::webview_version().is_err() {
        if shell::ask("Frostysuite needs WebView2 from Microsoft to show its window. Most PCs have it already, this one does not.\n\nOpen Microsoft's page for it?") { shell::page("https://developer.microsoft.com/microsoft-edge/webview2/"); }
        return;
    }
    let data = if installed { places.web() } else { temporary.clone() };
    if installed {
        std::thread::spawn(move || {
            // What the last time left behind, unless somebody is at work right now.
            if let Some(_lock) = work::lock(Duration::ZERO) { let _ = work::recover(); }
            let _ = std::fs::remove_dir_all(temporary);
        });
    }
    let built = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![view, look, install, remove, choose, folder, stop, stay, leave, open, page, again, ready, minimize, close])
        .setup(move |app| {
            std::thread::spawn(work::look);
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Frostysuite").window_classname(CLASS).inner_size(940.0, 548.0).resizable(false).maximizable(false).center()
                .decorations(false).shadow(true).visible(false).background_color(tauri::window::Color(17, 18, 20, 255)).data_directory(data).build()?;
            // Shown as soon as the page has painted. Should that never come, it shows anyway.
            std::thread::spawn(move || { std::thread::sleep(Duration::from_secs(4)); if !window.is_visible().unwrap_or(true) { let _ = window.show(); } });
            Ok(())
        })
        .on_window_event(|window, event| if let WindowEvent::CloseRequested { api, .. } = event {
            // Work is stopped or brought to its end first, never cut off.
            if work::status().busy.is_some() { api.prevent_close(); STOP.store(true, Ordering::SeqCst); CLOSING.store(true, Ordering::SeqCst); let _ = window.app_handle().get_webview_window("main").map(|window| window.hide()); }
        })
        .run(tauri::generate_context!());
    if built.is_err() { shell::say("Frostysuite could not open its window. Restart the PC and try again."); }
}
