//! Night mode: the movie stays, the other screens go dark, and everything comes back exactly as it was.
//!
//! One value per screen, 0 to 100, is all the person sees. The upper part is the monitor's own light. Below
//! `SHEET` the light is already at its lowest and a black sheet takes over, down to fully dark.
mod off;
mod screens;
mod sheets;

use axum::{extract::{ws::{Message, WebSocket}, WebSocketUpgrade}, http::StatusCode, response::Response, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use std::{collections::{HashMap, HashSet}, path::PathBuf, sync::{atomic::{AtomicUsize, Ordering}, mpsc, LazyLock, Mutex, MutexGuard, OnceLock}, time::Duration};
use tauri::{menu::{Menu, MenuItem}, tray::TrayIconBuilder, AppHandle};
use tokio::sync::broadcast;

const SHEET: u32 = 30;
/// How dark the other screens get the very first time.
const FIRST: u32 = 8;
/// The app's page may reload or drop for a moment. Gone for longer means closed or crashed.
/// A reload took 33 seconds on a PC that was busy with other things.
const GONE: Duration = Duration::from_secs(45);

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
#[serde(default)]
struct Saved {
    /// The values the person likes at night, by monitor. The movie's screen has its own.
    others: HashMap<String, u32>,
    movie: Option<u32>,
    /// The light of each monitor before night mode. Only filled while it is on, so finding it filled at
    /// the start means the last run ended without putting things back.
    before: HashMap<String, u32>,
}

#[derive(Default)]
struct State {
    on: bool, movie: Option<String>, saved: Saved, light: HashMap<String, Option<u32>>, sheet: HashMap<String, u32>,
    /// Blacked out screens. Never written down: a screen nobody can see must not come back by itself.
    black: HashSet<String>,
}

#[derive(Serialize)]
struct View { on: bool, screens: Vec<ViewScreen> }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ViewScreen { id: String, label: String, primary: bool, movie: bool, value: u32, own_light: bool, black: bool }

static STATE: LazyLock<Mutex<State>> = LazyLock::new(Default::default);
static NEWS: LazyLock<broadcast::Sender<()>> = LazyLock::new(|| broadcast::channel(8).0);
static WATCHERS: AtomicUsize = AtomicUsize::new(0);

/// Turning on and off never overlap: turning on reads how bright the screens are, and in the middle of turning off that
/// is still the darkness of the night. It would then be kept as the light to go back to.
static TURN: Mutex<()> = Mutex::new(());
fn turn() -> MutexGuard<'static, ()> { TURN.lock().unwrap_or_else(|broken| broken.into_inner()) }

fn state() -> MutexGuard<'static, State> { STATE.lock().unwrap_or_else(|broken| broken.into_inner()) }
pub fn is_on() -> bool { state().on }
fn file() -> PathBuf { crate::data_dir().join(if screens::pretend() { "night-test.json" } else { "night.json" }) }

/// Written beside and swapped in, so a crash in the middle never leaves half a file.
fn save(saved: &Saved) -> std::io::Result<()> {
    let new = file().with_extension("new");
    std::fs::write(&new, serde_json::to_vec_pretty(saved)?)?;
    std::fs::rename(new, file())
}

/// Value to (light, darkness of the sheet).
fn split(value: u32, own_light: bool) -> (u32, u32) {
    let value = value.min(100);
    if !own_light { return (100, 100 - value); }
    if value >= SHEET { (((value - SHEET) * 100 + (100 - SHEET) / 2) / (100 - SHEET), 0) } else { (0, 100 - value * 100 / SHEET) }
}

fn join(light: Option<u32>, sheet: u32) -> u32 {
    match light {
        None => 100 - sheet.min(100),
        Some(_) if sheet > 0 => (100 - sheet.min(100)) * SHEET / 100,
        Some(light) => SHEET + (light * (100 - SHEET) + 50) / 100,
    }
}

// Monitors take about 50 ms for each change. One thread does them in order and skips what is outdated already.
type Job = (String, u32, Option<mpsc::Sender<(String, bool)>>);
static JOBS: OnceLock<Mutex<mpsc::Sender<Job>>> = OnceLock::new();

fn set_light(output: &str, light: u32, done: Option<mpsc::Sender<(String, bool)>>) {
    let jobs = JOBS.get_or_init(|| {
        let (sender, inbox) = mpsc::channel::<Job>();
        std::thread::spawn(move || while let Ok(first) = inbox.recv() {
            let mut waiting = vec![first];
            waiting.extend(inbox.try_iter());
            for (n, (output, light, done)) in waiting.iter().enumerate() {
                let outdated = waiting[n + 1..].iter().any(|(other, ..)| other == output);
                // Somebody asked for another light since. That one counts then.
                let set = outdated || screens::set_light(output, *light);
                if let Some(done) = done { let _ = done.send((output.clone(), set)); }
            }
        });
        Mutex::new(sender)
    });
    if let Ok(jobs) = jobs.lock() { let _ = jobs.send((output.into(), light, done)); }
}

/// What is as good as off. A monitor also says that for a moment while it wakes up.
const DARK: u32 = 10;

/// The light to go back to. Normally exactly the one from before. Two things are different: a screen that was brightened
/// by hand during the night, and one that was dark before it, never get darker than they are now. The film's screen is
/// brightened by night mode itself, so there only the second one counts.
fn back_to(before: u32, now: Option<u32>, film: bool) -> u32 { if film && before >= DARK { before } else { before.max(now.unwrap_or(0)) } }

/// Everything that gets darkened has a note of its light first, on disk. A monitor that is plugged in during the night too.
/// Only call it while night mode is being changed.
fn note(all: &[screens::Screen]) -> Result<(), String> {
    let missing: Vec<_> = { let state = state(); all.iter().filter(|screen| !state.saved.before.contains_key(&screen.id)).cloned().collect() };
    if missing.is_empty() { return Ok(()); }
    // Its output may have had another monitor before, so what is known about the output does not count.
    let read = |output: &str| match screens::light(output) {
        Some(light) if light < DARK => { std::thread::sleep(Duration::from_millis(300)); screens::light(output).map(|again| again.max(light)).or(Some(light)) }
        light => light,
    };
    let lights: Vec<_> = std::thread::scope(|scope| missing.iter().map(|screen| scope.spawn(|| read(&screen.output))).collect::<Vec<_>>().into_iter().map(|job| job.join().ok().flatten()).collect());
    let mut state = state();
    let was = state.saved.before.clone();
    for (screen, light) in missing.iter().zip(lights) {
        state.light.insert(screen.output.clone(), light);
        if let Some(light) = light { state.saved.before.insert(screen.id.clone(), light); }
    }
    if state.saved.before == was { return Ok(()); }
    save(&state.saved).map_err(|error| { state.saved.before = was; format!("Night mode could not save how your screens are now, so it changed nothing ({error}).") })
}

/// Outside of night mode: screens that still have a note were unplugged or did not answer when it ended.
fn give_back() {
    let left = { let state = state(); if state.on || state.saved.before.is_empty() { return; } state.saved.before.clone() };
    let mut done = vec![];
    for screen in screens::list() {
        let Some(&light) = left.get(&screen.id) else { continue };
        if screens::set_light(&screen.output, back_to(light, screens::light(&screen.output), false)) { done.push(screen); }
    }
    if done.is_empty() { return; }
    let mut state = state();
    for screen in done { state.saved.before.remove(&screen.id); state.light.remove(&screen.output); }
    let _ = save(&state.saved);
}

/// A monitor that was just plugged in or woke up does not listen right away.
pub fn give_back_later() {
    std::thread::sleep(if screens::pretend() { Duration::ZERO } else { Duration::from_secs(3) });
    let _turn = turn();
    give_back();
}

/// Reads the light of screens not known yet. Slow, so never while holding the state.
fn learn(all: &[screens::Screen], again: bool) {
    let missing: Vec<_> = { let state = state(); all.iter().filter(|screen| (again && !state.on) || !state.light.contains_key(&screen.output)).map(|screen| screen.output.clone()).collect() };
    let read: Vec<_> = std::thread::scope(|scope| missing.iter().map(|output| scope.spawn(|| (output.clone(), screens::light(output)))).collect::<Vec<_>>().into_iter().filter_map(|job| job.join().ok()).collect());
    state().light.extend(read);
}

fn view(again: bool) -> View {
    // Never while night mode is being turned on or off: a light from halfway would be taken for the real one.
    let _turn = again.then(turn);
    if again { give_back(); }
    let all = screens::list();
    learn(&all, again);
    let state = state();
    View { on: state.on, screens: all.into_iter().map(|screen| {
        let light = state.light.get(&screen.output).copied().flatten();
        ViewScreen { value: join(light, state.sheet.get(&screen.output).copied().unwrap_or(0)), own_light: light.is_some(), black: state.black.contains(&screen.output),
            movie: state.movie.as_ref() == Some(&screen.output), id: screen.id, label: screen.label, primary: screen.primary }
    }).collect() }
}

fn apply(state: &mut State, output: &str, value: u32) {
    let own = state.light.get(output).copied().flatten().is_some();
    let (light, sheet) = split(value, own);
    if own { state.light.insert(output.into(), Some(light)); set_light(output, light, None); }
    state.sheet.insert(output.into(), sheet);
    sheets::send(sheets::Order::Set(output.into(), sheet));
}

fn start(movie: Option<String>, black: bool) -> Result<(), String> {
    let _turn = turn();
    let all = screens::list();
    if !state().on { give_back(); }
    learn(&all, true);
    note(&all)?;
    let movie = movie.and_then(|id| all.iter().find(|screen| screen.id == id).map(|screen| screen.output.clone())).or_else(screens::in_use);
    let mut state = state();
    state.on = true;
    state.movie = movie.clone();
    state.black.clear();
    for screen in &all {
        if Some(&screen.output) == movie.as_ref() {
            if let Some(value) = state.saved.movie { apply(&mut state, &screen.output, value.max(SHEET)); }
        } else {
            if black { state.black.insert(screen.output.clone()); }
            let value = if black { 0 } else { liked(&state, screen) };
            apply(&mut state, &screen.output, value);
        }
    }
    drop(state);
    sheets::send(sheets::Order::Key(true));
    if WATCHERS.load(Ordering::SeqCst) == 0 { end_if_alone(); }
    let _ = NEWS.send(());
    Ok(())
}

/// How this person likes the screen at night.
/// Never brighter than the screen was before: night mode only darkens.
fn liked(state: &State, screen: &screens::Screen) -> u32 {
    let liked = state.saved.others.get(&screen.id).copied().unwrap_or(FIRST);
    state.saved.before.get(&screen.id).map_or(liked, |&before| liked.min(join(Some(before), 0)))
}

/// One screen, or all but the film's, fully black or back to how it is at night.
fn blackout(id: Option<&str>, on: bool) -> bool {
    let _turn = turn();
    if !state().on { return false; }
    let all = screens::list();
    if note(&all).is_err() { return false; }
    let mut state = state();
    if !state.on || id.is_some_and(|id| !all.iter().any(|screen| screen.id == id)) { return false; }
    for screen in &all {
        if id.is_some_and(|id| screen.id != id) || state.movie.as_ref() == Some(&screen.output) { continue; }
        let changed = if on { state.black.insert(screen.output.clone()) } else { state.black.remove(&screen.output) };
        // Whoever dragged the slider all the way down wants to see something again too.
        if changed { let value = if on { 0 } else { liked(&state, screen).max(FIRST) }; apply(&mut state, &screen.output, value); }
    }
    drop(state);
    let _ = NEWS.send(());
    true
}

/// Puts everything back and only returns when the monitors have it.
pub fn stop() {
    let _turn = turn();
    let mut state = state();
    if !state.on { drop(state); return give_back(); }
    state.on = false;
    let film = state.movie.take();
    state.black.clear();
    let all = screens::list();
    for output in std::mem::take(&mut state.sheet).into_keys() { sheets::send(sheets::Order::Set(output, 0)); }
    sheets::send(sheets::Order::Key(false));
    let (done, wait) = mpsc::channel();
    let mut count = 0;
    let before = state.saved.before.clone();
    for screen in &all {
        let Some(&light) = before.get(&screen.id) else { continue };
        let light = back_to(light, state.light.get(&screen.output).copied().flatten(), film.as_ref() == Some(&screen.output));
        state.light.insert(screen.output.clone(), Some(light));
        set_light(&screen.output, light, Some(done.clone()));
        count += 1;
    }
    drop(state);
    let mut back = HashSet::new();
    for _ in 0..count { match wait.recv_timeout(Duration::from_secs(4)) { Ok((output, true)) => { back.insert(output); } Ok(_) => {} Err(_) => break } }
    let mut state = self::state();
    // A screen that was unplugged meanwhile or did not answer keeps its note and gets its light back at the next start.
    if !state.on {
        state.saved.before.retain(|id, _| !all.iter().any(|screen| screen.id == *id && back.contains(&screen.output)));
        let _ = save(&state.saved);
    }
    drop(state);
    let _ = NEWS.send(());
}

/// `night` is what the page thought when the slider moved. A value for the dark that arrives after night mode ended would
/// otherwise take the light of a screen that just got it back.
fn change(id: &str, value: u32, night: Option<bool>) -> bool {
    let _turn = turn();
    let Some(screen) = screens::list().into_iter().find(|screen| screen.id == id) else { return false };
    if night.is_some_and(|night| night != state().on) { return true; }
    learn(std::slice::from_ref(&screen), false);
    if state().on && note(std::slice::from_ref(&screen)).is_err() { return true; }
    let mut state = state();
    let movie = state.movie.as_ref() == Some(&screen.output);
    // A sheet outside of night mode would have nobody to take it away again.
    if !state.on && state.light.get(&screen.output).copied().flatten().is_none() { return true; }
    // Outside of night mode, and on the movie itself, the slider only moves the monitor's own light.
    let value = if state.on && !movie { value.min(100) } else { value.clamp(SHEET, 100) };
    state.black.remove(&screen.output);
    apply(&mut state, &screen.output, value);
    if state.on { if movie { state.saved.movie = Some(value); } else { state.saved.others.insert(screen.id, value); } }
    true
}

/// Ends night mode when the app's page stays away.
fn end_if_alone() {
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(GONE).await;
        if WATCHERS.load(Ordering::SeqCst) == 0 { let _ = tokio::task::spawn_blocking(stop).await; }
    });
}

/// Puts back what a crash or a power cut left behind.
fn repair() {
    let mut saved: Saved = std::fs::read(file()).ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default();
    if !saved.before.is_empty() {
        for screen in screens::list() {
            if let Some(&light) = saved.before.get(&screen.id) { if screens::set_light(&screen.output, back_to(light, screens::light(&screen.output), false)) { saved.before.remove(&screen.id); } }
        }
        let _ = save(&saved);
    }
    state().saved = saved;
}

async fn slow<R: Send + 'static>(job: impl FnOnce() -> R + Send + 'static) -> Result<R, (StatusCode, String)> {
    tokio::task::spawn_blocking(job).await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Night mode ran into a problem with your screens.".into()))
}
type Answer = Result<Json<View>, (StatusCode, String)>;

#[derive(Deserialize)]
struct Start { movie: Option<String>, #[serde(default)] black: bool }
#[derive(Deserialize)]
struct Black { id: Option<String>, on: bool }
#[derive(Deserialize)]
struct Value { id: String, value: u32, night: Option<bool> }

async fn hold(upgrade: WebSocketUpgrade) -> Response { upgrade.max_message_size(256).on_upgrade(watch) }

/// Stays open as long as the app's page lives. Tells it when something changed elsewhere (key, tray).
async fn watch(mut socket: WebSocket) {
    WATCHERS.fetch_add(1, Ordering::SeqCst);
    let mut news = NEWS.subscribe();
    loop {
        tokio::select! {
            message = socket.recv() => if !matches!(message, Some(Ok(_))) { break },
            event = news.recv() => match event {
                Err(broadcast::error::RecvError::Closed) => break,
                _ => if socket.send(Message::Text("{}".into())).await.is_err() { break },
            },
        }
    }
    if WATCHERS.fetch_sub(1, Ordering::SeqCst) == 1 && state().on { end_if_alone(); }
}

pub fn routes(_app: AppHandle) -> Router {
    Router::new()
        .route("/state", get(|| async { Answer::Ok(Json(slow(|| view(true)).await?)) }))
        .route("/start", post(|Json(body): Json<Start>| async move { slow(move || start(body.movie, body.black)).await?.map_err(|text| (StatusCode::INTERNAL_SERVER_ERROR, text))?; Answer::Ok(Json(slow(|| view(false)).await?)) }))
        .route("/stop", post(|| async { slow(stop).await?; Answer::Ok(Json(slow(|| view(false)).await?)) }))
        .route("/black", post(|Json(body): Json<Black>| async move {
            if !slow(move || blackout(body.id.as_deref(), body.on)).await? { return Err((StatusCode::NOT_FOUND, "That screen is not connected any more.".to_string())); }
            Answer::Ok(Json(slow(|| view(false)).await?))
        }))
        .nest("/off", off::routes())
        .route("/value", post(|Json(body): Json<Value>| async move { if slow(move || change(&body.id, body.value, body.night)).await? { Ok(StatusCode::NO_CONTENT) } else { Err((StatusCode::NOT_FOUND, "That screen is not connected any more.".to_string())) } }))
        .route("/hold", get(hold))
}

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    std::thread::spawn(repair).join().ok();
    let back = MenuItem::with_id(app, "back", "Bring my screens back", true, Some("Ctrl+Alt+N"))?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let movies = MenuItem::with_id(app, "movies", "Open Movies", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&movies, &back, &quit])?;
    let mut tray = TrayIconBuilder::with_id("frosty").tooltip("Frosty Companion").menu(&menu).on_menu_event(|app, event| match event.id().as_ref() {
        "movies" => crate::apps::open_from_tray(),
        "back" => { std::thread::spawn(stop); }
        "quit" => app.exit(0),
        _ => {}
    });
    if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
    tray.build(app)?;
    Ok(())
}

pub fn exit(_app: &AppHandle) { stop(); }

/// `--restore` puts the screens back without starting anything else.
pub fn command_line() -> bool {
    let wanted = std::env::args().any(|word| word == "--restore");
    if wanted { repair(); }
    wanted
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_slider_covers_light_and_sheet() {
        assert_eq!(split(100, true), (100, 0));
        assert_eq!(split(SHEET, true), (0, 0));
        assert_eq!(split(0, true), (0, 100));
        assert_eq!(split(40, false), (100, 60));
        for own in [true, false] { for value in 0..=100 {
            let (light, sheet) = split(value, own);
            assert!(join(own.then_some(light), sheet).abs_diff(value) <= 1, "{value} {own}");
        } }
        for value in 1..=100 { let (a, b) = (split(value - 1, true), split(value, true)); assert!(b.0 >= a.0 && b.1 <= a.1); }
    }

    #[test]
    fn everything_comes_back() {
        std::env::set_var("FROSTY_FAKE_SCREENS", "1");
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let _inside = runtime.enter();
        let _ = std::fs::remove_file(file());
        let lights = || ["P0", "P1", "P2"].map(|output| screens::light(output).unwrap());
        assert_eq!(lights(), [80, 70, 60]);
        WATCHERS.store(1, Ordering::SeqCst);
        start(None, false).unwrap();
        start(None, false).unwrap(); // pressed twice: must not take the dark values for the old ones
        assert!(change("pretend-0", 50, None));
        assert!(change("pretend-1", 5, Some(true))); // the movie never gets a sheet
        std::thread::sleep(Duration::from_millis(100));
        assert_eq!(lights(), [29, 0, 0]);
        assert_eq!(state().sheet["P1"], 0);
        // Blacked out and back, without forgetting what the person likes.
        assert!(blackout(None, true));
        assert_eq!(["P0", "P1", "P2"].map(|output| state().sheet[output]), [100, 0, 100]);
        assert!(blackout(Some("pretend-0"), false));
        assert!(!blackout(Some("nothing"), true));
        { let now = state(); assert_eq!((now.saved.others["pretend-0"], now.black.len()), (50, 1)); }
        assert!(blackout(None, false));
        std::thread::sleep(Duration::from_millis(100));
        assert_eq!(lights()[0], 29);
        // As if the program had been killed here.
        let left: Saved = serde_json::from_slice(&std::fs::read(file()).unwrap()).unwrap();
        assert_eq!(left.before["pretend-0"], 80);
        stop();
        assert_eq!(lights(), [80, 70, 60]);
        assert!(state().saved.before.is_empty());
        assert_eq!(state().saved.others["pretend-0"], 50);
        std::fs::write(file(), serde_json::to_vec(&left).unwrap()).unwrap();
        screens::set_light("P0", 3);
        repair();
        assert_eq!(lights(), [80, 70, 60]);
        // Off and on again right away, many times: the dark never becomes the light to go back to.
        for _ in 0..20 { let off = std::thread::spawn(stop); start(None, false).unwrap(); off.join().unwrap(); }
        stop();
        assert_eq!(lights(), [80, 70, 60]);
        // It was dark before, and the person made it bright during the night: it stays bright.
        screens::set_light("P0", 0);
        start(None, false).unwrap();
        assert!(change("pretend-0", 100, None));
        stop();
        assert_eq!(lights(), [100, 70, 60]);
        let how = |number: usize, sign| screens::pretended(|all| all[number].1 = sign);
        let set = |all: [u32; 3]| for (number, light) in all.into_iter().enumerate() { screens::set_light(&format!("P{number}"), light); };
        let settle = || std::thread::sleep(Duration::from_millis(100));
        // The last of the slider arrives after night mode ended.
        set([80, 70, 60]);
        start(None, false).unwrap();
        stop();
        assert!(change("pretend-0", 8, Some(true)));
        settle();
        assert_eq!(lights(), [80, 70, 60]);
        // The film's screen goes back exactly, also when night mode had made it brighter.
        start(None, false).unwrap();
        assert!(change("pretend-1", 100, Some(true)));
        stop();
        assert_eq!(lights(), [80, 70, 60]);
        // Bright nights from before never raise the light of the day.
        assert_eq!(state().saved.others["pretend-0"], 100);
        { let mut state = state(); state.saved.movie = None; state.saved.others.clear(); }
        // One does not answer when night mode ends, and gets its light once it does.
        start(None, true).unwrap();
        settle();
        how(2, '?');
        stop();
        assert_eq!(state().saved.before.len(), 1);
        how(2, ' ');
        assert_eq!(lights(), [80, 70, 0]);
        view(true);
        assert_eq!((lights(), state().saved.before.len()), ([80, 70, 60], 0));
        // Unplugged during the night, night mode over, plugged in again.
        start(None, false).unwrap();
        settle();
        how(0, '!');
        stop();
        how(0, ' ');
        assert_eq!(lights(), [0, 70, 60]);
        give_back_later();
        assert_eq!(lights(), [80, 70, 60]);
        // Plugged in during the night and blacked out then.
        how(0, '!');
        start(None, false).unwrap();
        how(0, ' ');
        assert!(blackout(None, true));
        settle();
        assert_eq!(lights(), [0, 70, 0]);
        stop();
        assert_eq!(lights(), [80, 70, 60]);
        // The panel is refreshed all the time while night mode goes on and off.
        let looks: Vec<_> = (0..4).map(|_| std::thread::spawn(|| for _ in 0..200 { view(true); })).collect();
        for _ in 0..50 { start(None, true).unwrap(); stop(); }
        for look in looks { look.join().unwrap(); }
        assert_eq!(lights(), [80, 70, 60]);
        // Somebody who likes a screen dark has it dark again afterwards.
        set([0, 70, 60]);
        start(None, false).unwrap();
        stop();
        assert_eq!(lights(), [0, 70, 60]);
        let _ = std::fs::remove_file(file());
    }
}
