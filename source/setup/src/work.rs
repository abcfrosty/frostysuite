//! Installing, updating and removing. The window and the quiet update both do it through here.
use crate::{apps::{self, App, Kind, APPS}, net::{self, Asset, Fail, STOP, STOPPED}, places::{self, EXE}, release::{self, Offer, Offers, SELF}, running, shell, state::{self, Installed, Part}, swap};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs::File, os::windows::{fs::OpenOptionsExt, process::CommandExt}, path::{Path, PathBuf}, process::{Command, Stdio}, sync::{atomic::Ordering, Mutex, MutexGuard}, time::{Duration, Instant}};

/// The companion may ask as often as it likes. GitHub is only asked this often.
const PAUSE: u64 = 6 * 3600;

#[derive(Default)]
pub struct Status {
    /// What is going on right now, in words. Empty when nothing is.
    pub busy: Option<String>,
    pub done: u64,
    pub total: u64,
    /// Where the app that is worked on now begins, and how much it is.
    pub from: u64,
    pub span: u64,
    /// Whether it can be stopped at this moment.
    pub stop: bool,
    /// Another program an app needs is being fetched or set up, not the app itself.
    pub helping: bool,
    /// Its setup is open and waits for the person.
    pub turn: bool,
    pub app: String,
    /// What happened to each app last, and whether that is bad news.
    pub notes: BTreeMap<String, (String, bool)>,
    pub offers: Offers,
    pub looking: bool,
    /// Why GitHub could not be asked.
    pub trouble: Option<String>,
    /// The program was replaced and shows its new self at the next start.
    pub restart: bool,
}
static STATUS: Mutex<Option<Status>> = Mutex::new(None);

pub struct Held(MutexGuard<'static, Option<Status>>);
impl std::ops::Deref for Held { type Target = Status; fn deref(&self) -> &Status { self.0.as_ref().unwrap() } }
impl std::ops::DerefMut for Held { fn deref_mut(&mut self) -> &mut Status { self.0.as_mut().unwrap() } }
pub fn status() -> Held {
    let mut held = STATUS.lock().unwrap_or_else(|broken| broken.into_inner());
    held.get_or_insert_with(Status::default);
    Held(held)
}

fn tell(text: String, stop: bool) { let mut status = status(); status.busy = Some(text); status.stop = stop; }

/// Only one at a time works on the folder. Windows lets go of it by itself when a program ends in any way.
pub fn lock(most: Duration) -> Option<File> {
    let own = places::get().own();
    std::fs::create_dir_all(&own).ok()?;
    let begin = Instant::now();
    loop {
        match std::fs::OpenOptions::new().create(true).truncate(false).write(true).share_mode(0).open(own.join("lock")) {
            Ok(file) => return Some(file),
            Err(_) if begin.elapsed() < most => std::thread::sleep(Duration::from_millis(200)),
            Err(_) => return None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone)]
struct Staged { version: String, size: u64, sha256: String, unpacked: u64 }
type Waiting = BTreeMap<String, Staged>;

fn waiting() -> Waiting { state::read(&places::get().new().join("waiting.json")).unwrap_or_default() }
fn wait_for(change: impl FnOnce(&mut Waiting)) -> std::io::Result<()> { let mut list = waiting(); change(&mut list); state::write(&places::get().new().join("waiting.json"), &list) }

/// The file name of a part in a release.
fn file(id: &str) -> &'static str { match apps::find(id).map(|app| &app.kind) { Some(Kind::Pack { file, .. } | Kind::Own { file, .. }) => file, None => EXE } }

/// Tidies up after whatever happened last time. Only with the lock in hand.
pub fn recover() -> Result<(), String> {
    let places = places::get();
    swap::recover(&places.root)?;
    let keep: Vec<&str> = waiting().keys().map(|id| file(id)).chain(["waiting.json"]).collect();
    for entry in std::fs::read_dir(places.new()).into_iter().flatten().flatten() {
        if keep.iter().any(|name| entry.file_name() == *name) { continue; }
        let _ = if entry.file_type().is_ok_and(|kind| kind.is_dir()) { std::fs::remove_dir_all(entry.path()) } else { std::fs::remove_file(entry.path()) };
    }
    std::fs::create_dir_all(places.new()).map_err(crate::words::disk)
}

/// Where an app with its own installer puts itself.
pub fn own_place(app: &App) -> Option<PathBuf> {
    let Kind::Own { folder, file, .. } = app.kind else { return None };
    Some(places::get().programs.join(folder).join(file))
}
pub fn own_installed(app: &App) -> Option<PathBuf> { own_place(app).filter(|path| path.is_file()) }
/// Whether the installed one understands what we ask of it. An older one would just open its window.
fn understands(app: &App, exe: &Path) -> bool { matches!(app.kind, Kind::Own { knows, .. } if shell::version_of(exe).is_some_and(|version| !state::newer(knows, &version))) }
pub fn installed(app: &App) -> bool { own_installed(app).is_some() || Installed::load(&places::get().root).apps.contains_key(app.id) }
pub fn need_missing(app: &App) -> bool { app.need.as_ref().is_some_and(|need| !need.programs.iter().any(|program| match program.strip_prefix("*/") { Some(program) => places::get().shared.join(program), None => places::get().programs.join(program) }.is_file())) }

/// Fetches the setup of the program an app needs from its makers and opens it. The person goes through it.
/// When that does not work, its page opens in the browser instead.
pub fn help(app: &App) {
    let Some(need) = app.need.as_ref().filter(|_| need_missing(app)) else { return };
    let Some(setup) = &need.setup else { return shell::page(need.page) };
    status().notes.remove(app.id);
    status().helping = true;
    let result = run_setup(app, need, setup);
    { let mut status = status(); (status.helping, status.turn) = (false, false); }
    match result {
        Ok(()) => {}
        Err(text) if text == STOPPED => {}
        Err(text) if text == NOT_BEGUN => note(app.id, format!("The setup of {} was not allowed to start. Press \"{}\" to try again.", need.name, need.button), true),
        Err(_) => { note(app.id, format!("{} could not be fetched from here, so its page is open in your browser.", need.name), true); shell::page(need.page); }
    }
}

const NOT_BEGUN: &str = "not begun";

fn run_setup(app: &App, need: &apps::Need, setup: &apps::Setup) -> Result<(), String> {
    let mut expected = Asset { size: setup.size, sha256: setup.sha256.into() };
    if let Some((size, sum)) = places::test("NEED").as_deref().and_then(|text| text.split_once(' ')) { expected = Asset { size: size.parse().unwrap_or(0), sha256: sum.into() }; }
    let folder = places::get().new();
    std::fs::create_dir_all(&folder).map_err(crate::words::disk)?;
    let path = folder.join(format!("{}Setup.exe", need.name));
    { let mut status = status(); status.app = app.id.into(); (status.done, status.total, status.from, status.span) = (0, expected.size, 0, 0); }
    tell(format!("Downloading {}", need.name), true);
    net::download(setup.address, net::OUTSIDE, &path, &expected, &mut |size| status().done = size).map_err(|fail| match fail { Fail::Say(text) => text, Fail::Nothing => String::new() })?;
    { let mut status = status(); (status.done, status.total) = (0, 0); }
    tell(format!("The {} setup is open", need.name), true);
    // By way of Windows, so it can ask for permission: OBS Studio goes to the programs of the whole PC.
    let begun = shell::run(&path).map_err(|_| { let _ = std::fs::remove_file(&path); NOT_BEGUN.to_string() })?;
    status().turn = true;
    // Nobody is held up by a setup that stays open.
    while !STOP.load(Ordering::SeqCst) && !begun.ended() { std::thread::sleep(Duration::from_millis(200)); }
    // In use while the setup still runs. Then it goes the next time something is tidied up.
    let _ = std::fs::remove_file(&path);
    Ok(())
}

/// Asks GitHub what there is.
pub fn look() {
    { let mut status = status(); if status.looking { return; } status.looking = true; }
    let mut offers = Offers::new();
    let mut trouble = None;
    match release::ours() {
        Ok(found) => { offers = found; mark_looked(); }
        Err(Fail::Nothing) => {
            for app in APPS { offers.insert(app.id.into(), Err(release::NOT_YET.into())); }
            mark_looked();
        }
        Err(Fail::Say(text)) => trouble = Some(text),
    }
    let mut status = status();
    status.offers = offers;
    status.trouble = trouble;
    status.looking = false;
}

fn mark_looked() {
    let root = &places::get().root.clone();
    if !places::get().exe().is_file() { return; }
    // Somebody else at work just now writes the list anew anyway.
    if let Some(_lock) = lock(Duration::ZERO) {
        let mut here = Installed::load(root);
        if here.suite.is_some() { here.checked = state::now(); let _ = here.save(root); }
    }
}

fn enough_room(need: u64) -> Result<(), String> {
    if shell::room(&places::get().root).is_some_and(|free| free < need + (100 << 20)) { return Err(crate::words::disk(std::io::Error::from_raw_os_error(112))); }
    Ok(())
}

/// Gets the file of a part, unless it is here already. It waits in the folder for new things afterwards.
fn fetch(id: &str, name: &str, offer: &Offer) -> Result<PathBuf, String> {
    let path = places::get().new().join(file(id));
    let before = status().done;
    if net::matches(&path, &offer.asset) { status().done = before + offer.asset.size; return Ok(path); }
    if offer.address.is_empty() { used(id); return Err("The waiting update is damaged. It is fetched again next time.".into()); }
    enough_room(offer.asset.size + offer.unpacked)?;
    tell(format!("Downloading {name}"), true);
    let _ = std::fs::remove_file(&path);
    net::download(&offer.address, offer.repo, &path, &offer.asset, &mut |size| status().done = before + size).map_err(|fail| match fail { Fail::Say(text) => text, Fail::Nothing => format!("{name} is not available yet.") })?;
    // The file was right a moment ago. If it is gone now, Windows Security has taken it.
    if !net::matches(&path, &offer.asset) { refuse(id, offer); return Err(crate::words::BLOCKED.into()); }
    Ok(path)
}

fn keep(id: &str, offer: &Offer) -> Result<(), String> {
    wait_for(|list| { list.insert(id.into(), Staged { version: offer.version.clone(), size: offer.asset.size, sha256: offer.asset.sha256.clone(), unpacked: offer.unpacked }); }).map_err(crate::words::disk)
}
fn used(id: &str) { let _ = std::fs::remove_file(places::get().new().join(file(id))); let _ = wait_for(|list| { list.remove(id); }); }
/// So a broken release is not fetched over and over.
fn refuse(id: &str, offer: &Offer) { let root = &places::get().root.clone(); let mut here = Installed::load(root); here.refused.insert(id.into(), offer.asset.sha256.clone()); let _ = here.save(root); used(id); }

pub enum Done { Yes, Waits(String) }

/// Installs or updates an app that comes as a pack.
fn pack(app: &'static App, offer: &Offer) -> Result<Done, String> {
    let Kind::Pack { folders, needs, .. } = &app.kind else { return Err("This app has its own installer.".into()) };
    let places = places::get();
    let pack = fetch(app.id, app.name, offer)?;
    keep(app.id, offer)?;
    if let Some(why) = running::busy(app) { return Ok(Done::Waits(why)); }
    enough_room(offer.unpacked)?;
    tell(format!("Unpacking {}", app.name), true);
    let fresh = places.new().join(format!("{}-files", app.id));
    let _ = std::fs::remove_dir_all(&fresh);
    std::fs::create_dir_all(&fresh).map_err(crate::words::disk)?;
    let before = status().done;
    let unpacked = crate::pack::unpack(&pack, &fresh, folders, needs, &mut |size| { status().done = before + size / 2; if STOP.load(Ordering::SeqCst) { Err(STOPPED.into()) } else { Ok(()) } });
    let result = unpacked.and_then(|unpacked| {
        running::normal_speed();
        tell(format!("Putting {} in place", app.name), false);
        put_pack(app, offer, &fresh, unpacked)
    });
    let _ = std::fs::remove_dir_all(&fresh);
    // The same broken or blocked version is not tried again by itself.
    if result.as_ref().is_err_and(|text| [crate::pack::DAMAGED, crate::words::BLOCKED].contains(&text.as_str()) || text.ends_with(NO_START)) { refuse(app.id, offer); }
    result
}

const NO_START: &str = "does not start on this PC, so nothing was changed.";

/// All files are there and can be read. Windows Security takes away what it does not like, or does not let it be opened.
fn all_there(folder: &Path, files: &[String]) -> Result<(), String> {
    let blocked = files.iter().any(|name| match File::open(folder.join(name)) {
        Ok(_) => false,
        Err(error) => crate::words::blocked(&error) || error.kind() == std::io::ErrorKind::NotFound,
    });
    if blocked { Err(crate::words::BLOCKED.into()) } else { Ok(()) }
}

/// Starts a new program for a moment, while the old one is still in its place.
fn starts(name: &str, program: &Path, words: &[&str]) -> Result<(), String> {
    let failed = |error: std::io::Error| if crate::words::blocked(&error) || !program.exists() { crate::words::BLOCKED.to_string() } else { format!("The new {name} {NO_START}") };
    let mut child = Command::new(program).args(words).creation_flags(running::HIDDEN).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(failed)?;
    let begin = Instant::now();
    let good = loop {
        match child.try_wait() {
            Ok(Some(code)) => break code.success(),
            Ok(None) if begin.elapsed() < Duration::from_secs(30) => std::thread::sleep(Duration::from_millis(50)),
            _ => { let _ = child.kill(); let _ = child.wait(); break false; }
        }
    };
    if good && program.exists() { Ok(()) } else { Err(failed(std::io::Error::other(""))) }
}

fn put_pack(app: &App, offer: &Offer, fresh: &Path, unpacked: crate::pack::Unpacked) -> Result<Done, String> {
    let Kind::Pack { program, trial, .. } = &app.kind else { return Err(String::new()) };
    let root = &places::get().root.clone();
    // Asked again, because unpacking took a while, and once more when its helper is gone.
    if let Some(why) = running::busy(app) { return Ok(Done::Waits(why)); }
    blocked_test("unpacked", &fresh.join(program));
    all_there(fresh, &unpacked.files)?;
    starts(app.name, &fresh.join(program), trial)?;
    let program = &root.join(program);
    let running = running::end(program)?;
    let result = match running::busy(app) {
        Some(why) => Ok(Done::Waits(why)),
        None => {
            let known = Installed::load(root).apps.get(app.id).map(|part| part.files.clone()).unwrap_or_default();
            let check = || { blocked_test("placed", program); std::thread::sleep(Duration::from_millis(700)); all_there(root, &unpacked.files) };
            swap::swap(root, app.id, Some(swap::Fresh { folder: fresh, files: &unpacked.files, check: &check }), &known, |swap| {
                let mut here = Installed::load(root);
                here.apps.insert(app.id.into(), Part { version: offer.version.clone(), swap: swap.into(), size: unpacked.size, files: unpacked.files.clone() });
                here.refused.remove(app.id);
                here.save(root)
            }).map(|_| { used(app.id); Done::Yes })
        }
    };
    // It was in the tray before, so it is again, whichever version is in place now.
    if running { running::start_again(program); }
    result
}

/// Test builds can act as if Windows Security had taken a file away.
fn blocked_test(at: &str, file: &Path) { if places::test("BLOCK").as_deref() == Some(at) { let _ = std::fs::remove_file(file); } }

/// Whether an installed app still has what it needs.
pub fn whole(app: &App) -> bool { match &app.kind { Kind::Pack { needs, .. } => { let root = places::get().root.clone(); needs.iter().all(|need| root.join(need).is_file()) } _ => true } }

/// Puts a program file in our place and lets the running one step aside.
fn put_exe(fresh: &Path, version: &str) -> Result<(), String> {
    let places = places::get();
    let old = places.old().join(format!("Frostysuite-{}.exe", state::mark()));
    std::fs::create_dir_all(places.old()).map_err(crate::words::disk)?;
    let had = places.exe().exists();
    if had { swap::rename(&places.exe(), &old).map_err(crate::words::disk)?; }
    let put = || -> std::io::Result<()> {
        if places::test("BREAK").as_deref() == Some("exe") { return Err(std::io::Error::from_raw_os_error(1117)); }
        swap::rename(fresh, &places.exe())?;
        blocked_test("exe", &places.exe());
        std::thread::sleep(Duration::from_millis(300));
        File::open(places.exe()).map_err(|error| if error.kind() == std::io::ErrorKind::NotFound { std::io::Error::from_raw_os_error(225) } else { error })?;
        let mut here = Installed::load(&places.root);
        here.suite = Some(version.into());
        here.refused.remove(SELF);
        here.save(&places.root)
    };
    if let Err(error) = put() {
        if had { let _ = std::fs::remove_file(places.exe()); let _ = swap::rename(&old, &places.exe()); }
        return Err(crate::words::disk(error));
    }
    let _ = std::fs::remove_file(old);
    Ok(())
}

/// Frostysuite brings itself up to date.
fn renew(offer: &Offer) -> Result<(), String> {
    let path = fetch(SELF, "Frostysuite", offer)?;
    keep(SELF, offer)?;
    tell("Updating Frostysuite".into(), false);
    // The new one has to start at all before it may replace this one.
    if let Err(text) = starts("Frostysuite", &path, &["--check"]) { refuse(SELF, offer); return Err(text); }
    if let Err(text) = put_exe(&path, &offer.version) { if text == crate::words::BLOCKED { refuse(SELF, offer); } return Err(text); }
    used(SELF);
    register();
    status().restart = true;
    Ok(())
}

/// Copies the program to its place, wherever it was started from.
pub fn settle() -> Result<(), String> {
    let places = places::get();
    let me = std::env::current_exe().map_err(crate::words::disk)?;
    let here = Installed::load(&places.root).suite;
    if running::same(&me, &places.exe()) {
        // Downloaded right into the folder that was picked: it is in its place already.
        if here.is_none() { let mut here = Installed::load(&places.root); here.suite = Some(crate::version().into()); here.save(&places.root).map_err(crate::words::disk)?; settle_in()?; }
        return Ok(());
    }
    if places.exe().is_file() && here.as_deref().is_some_and(|here| !state::newer(crate::version(), here)) { return Ok(()); }
    let copy = places.new().join("copy.exe");
    std::fs::copy(me, &copy).map_err(crate::words::disk)?;
    put_exe(&copy, crate::version())?;
    settle_in()
}

fn settle_in() -> Result<(), String> {
    let places = places::get();
    let mut here = Installed::load(&places.root);
    if !here.links.contains_key(SELF) {
        let link = shell::link(&places.menu, &shell::Link { name: "Frostysuite", about: "Your Frosty apps in one place", program: places.exe(), words: "", icon: places.exe(), group: "FrostySuite.Home" });
        here.links.insert(SELF.into(), link.into_iter().collect());
        here.save(&places.root).map_err(crate::words::disk)?;
    }
    register();
    Ok(())
}

fn register() {
    let places = places::get();
    let here = Installed::load(&places.root);
    let size = here.apps.values().map(|part| part.size).sum::<u64>() + std::fs::metadata(places.exe()).map_or(0, |about| about.len());
    let _ = shell::register(here.suite.as_deref().unwrap_or(crate::version()), size);
}

/// What somebody can choose for each app, and change later.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
pub struct Choice { pub menu: bool, pub desktop: bool, pub startup: bool }

impl Choice {
    pub fn first(app: &App) -> Self { Choice { menu: true, desktop: app.desktop, startup: app.startup.as_ref().is_some_and(|startup| startup.on) } }
    /// How it is right now. Asked of Windows each time, because shortcuts and startup can be changed outside of here too.
    pub fn now(app: &App) -> Self {
        let places = places::get();
        Choice { menu: !shell::links(&places.menu, app.name).is_empty(), desktop: !shell::links(&places.desktop, app.name).is_empty(), startup: starts_with_windows(app) }
    }
}

/// The program Windows starts for this app.
fn program(app: &App) -> PathBuf { match &app.kind { Kind::Pack { program, .. } => places::get().root.join(program.replace('/', "\\")), Kind::Own { .. } => own_place(app).unwrap_or_default() } }

fn starts_with_windows(app: &App) -> bool {
    let Some(startup) = &app.startup else { return false };
    shell::startup(startup.entry).is_some_and(|command| command.to_lowercase().contains(&program(app).to_string_lossy().to_lowercase()))
}

fn link(here: &mut Installed, app: &App, folder: &Path) -> Result<(), String> {
    let program = program(app);
    let (words, icon, group) = match &app.kind {
        Kind::Pack { words, icon, group, .. } => (*words, places::get().root.join(icon.replace('/', "\\")), *group),
        Kind::Own { .. } => ("", program.clone(), ""),
    };
    let path = shell::link(folder, &shell::Link { name: app.name, about: app.line, program, words, icon, group })?;
    let list = here.links.entry(app.id.into()).or_default();
    if !list.contains(&path) { list.push(path); }
    Ok(())
}

fn set_link(app: &App, folder: &Path, on: bool) -> Result<(), String> {
    let root = &places::get().root.clone();
    let there = shell::links(folder, app.name);
    if on != there.is_empty() { return Ok(()); }
    let mut here = Installed::load(root);
    let result = if on { link(&mut here, app, folder) } else {
        shell::unlink(&there);
        if let Some(list) = here.links.get_mut(app.id) { list.retain(|path| !there.contains(path)); }
        if there.iter().any(|path| path.exists()) { Err("Windows did not let go of the shortcut.".into()) } else { Ok(()) }
    };
    here.save(root).map_err(crate::words::disk)?;
    result
}

fn set_startup(app: &App, on: bool) -> Result<(), String> {
    let Some(startup) = &app.startup else { return Ok(()) };
    if on == starts_with_windows(app) { return Ok(()); }
    let exe = program(app);
    if let Kind::Own { .. } = app.kind {
        if !understands(app, &exe) { return Err(format!("This {} is too old for that. Open it once, so it can update.", app.name)); }
        // It looks after its own entry. Only switched off while it does not run, there is no reason to start it for that.
        if on || running::runs(&exe) {
            running::begin(&exe, &["--startup", if on { "on" } else { "off" }, "--autostart"]).map_err(|_| format!("{} did not start. Try again.", app.name))?;
            let begin = Instant::now();
            while starts_with_windows(app) != on { if begin.elapsed() > Duration::from_secs(10) { return Err(format!("{} did not take the change. Open it and try again.", app.name)); } std::thread::sleep(Duration::from_millis(100)); }
            return Ok(());
        }
    }
    shell::set_startup(startup.entry, on.then(|| format!("\"{}\"", exe.display())).as_deref())
}

/// Changes what was chosen for an app that is here. Goes on after a mistake, and says the first one.
pub fn choose(app: &App, choice: Choice) -> Result<(), String> {
    if !installed(app) { return Ok(()); }
    let places = places::get();
    let (menu, desktop, startup) = (set_link(app, &places.menu, choice.menu), set_link(app, &places.desktop, choice.desktop), set_startup(app, choice.startup));
    menu.and(desktop).and(startup)
}

fn note(id: &str, text: impl Into<String>, bad: bool) { status().notes.insert(id.into(), (text.into(), bad)); }

/// Adds or updates one app.
fn one(app: &'static App, offer: &Offer, choice: Option<Choice>) -> Result<Done, String> {
    let choice = choice.unwrap_or_else(|| Choice::first(app));
    if let Kind::Own { .. } = app.kind {
        let path = fetch(app.id, app.name, offer)?;
        let begin = running::begin(&path, &["--startup", if choice.startup { "on" } else { "off" }]);
        begin.map_err(|error| if error.raw_os_error() == Some(225) { crate::words::disk(error) } else { format!("{} did not start. Try again.", app.name) })?;
        note(app.id, format!("{} is setting itself up now.", app.name), false);
        // It copies itself to its place first. The shortcuts lead there.
        let begin = Instant::now();
        while own_installed(app).is_none() && begin.elapsed() < Duration::from_secs(30) { std::thread::sleep(Duration::from_millis(100)); }
        if own_installed(app).is_none() { return Err(format!("{} did not finish setting itself up. Try again.", app.name)); }
        let places = places::get();
        if let Err(text) = set_link(app, &places.menu, choice.menu).and(set_link(app, &places.desktop, choice.desktop)) { note(app.id, format!("{} is installed, but a shortcut is missing. {text}", app.name), true); }
        return Ok(Done::Yes);
    }
    let places = places::get();
    let first = !Installed::load(&places.root).apps.contains_key(app.id);
    let done = pack(app, offer)?;
    if let Done::Waits(_) = done { return Ok(done); }
    if first {
        // Only once. Somebody who deletes a shortcut later does not want it back with every update.
        let result = choose(app, choice);
        if let Err(text) = result { note(app.id, format!("{} is installed, but not everything you picked worked. {text}", app.name), true); }
    }
    register();
    Ok(done)
}

fn units(id: &str, offer: &Offer) -> u64 { if matches!(apps::find(id).map(|app| &app.kind), Some(Kind::Pack { .. })) { offer.asset.size + offer.asset.size / 2 } else { offer.asset.size } }

/// What the buttons in the window do. `with_self` also renews Frostysuite when there is something newer.
pub fn install(ids: &[String], with_self: bool, choices: &BTreeMap<String, Choice>) {
    let mut list: Vec<(String, Offer)> = ids.iter().filter_map(|id| Some((id.clone(), status().offers.get(id)?.clone().ok()?))).collect();
    if with_self { if let Some(offer) = self_update() { list.insert(0, (SELF.into(), offer)); } }
    { let mut status = status(); status.done = 0; status.total = list.iter().map(|(id, offer)| units(id, offer)).sum(); for (id, _) in &list { status.notes.remove(id); } }
    let ready = recover().and_then(|_| settle());
    if let Err(text) = ready { for (id, _) in &list { note(id, text.clone(), true); } return; }
    let mut through = 0;
    for (id, offer) in list {
        if STOP.load(Ordering::SeqCst) { break; }
        { let mut status = status(); status.done = through; status.from = through; status.span = units(&id, &offer); status.app = id.clone(); }
        through += units(&id, &offer);
        let result = match apps::find(&id) { Some(app) => one(app, &offer, choices.get(&id).copied()), None => renew(&offer).map(|_| Done::Yes) };
        match result {
            Ok(Done::Yes) => {}
            Ok(Done::Waits(why)) => note(&id, format!("{why} The new version is ready. Close it, then press Update."), true),
            Err(text) => { let bad = text != STOPPED; note(&id, text, bad) }
        }
        status().done = through;
    }
}

pub fn self_update() -> Option<Offer> {
    let here = Installed::load(&places::get().root).suite?;
    status().offers.get(SELF)?.clone().ok().filter(|offer| state::newer(&offer.version, &here))
}

pub fn remove(id: &str) -> Result<(), String> {
    let places = places::get();
    recover()?;
    let Some(app) = apps::find(id) else { return Ok(()) };
    let Kind::Pack { program, .. } = &app.kind else { return remove_own(app) };
    let Some(part) = Installed::load(&places.root).apps.get(id).cloned() else { return Ok(()) };
    if let Some(why) = running::busy(app) { return Err(format!("{why} Close it first.")); }
    tell(format!("Removing {}", app.name), false);
    let program = places.root.join(program);
    let running = running::end(&program)?;
    let result = swap::swap(&places.root, id, None, &part.files, |_| { let mut here = Installed::load(&places.root); here.apps.remove(id); here.save(&places.root) });
    if let Err(text) = result { if running { running::start_again(&program); } return Err(text); }
    if let Some(startup) = app.startup.as_ref().filter(|_| starts_with_windows(app)) { let _ = shell::set_startup(startup.entry, None); }
    shell::forget_links_to(&program);
    for folder in [&places.menu, &places.desktop] { shell::unlink(&shell::links(folder, app.name)); }
    let mut here = Installed::load(&places.root);
    shell::unlink(&here.links.remove(id).unwrap_or_default());
    used(id);
    here.save(&places.root).map_err(crate::words::disk)?;
    register();
    Ok(())
}

/// An app with its own installer ends itself and tidies up. We take the program away after that, and nothing else from its folder.
fn remove_own(app: &App) -> Result<(), String> {
    let places = places::get();
    let Some(exe) = own_installed(app) else { return Ok(()) };
    if !understands(app, &exe) { return Err(format!("This {} is too old to be removed here. Open it once so it can update, or remove it in its settings.", app.name)); }
    tell(format!("Removing {}", app.name), false);
    running::begin(&exe, &["--uninstall"]).map_err(|_| format!("{} did not answer. Restart the PC and try again.", app.name))?;
    // It may have to finish a recording first.
    if !running::ended(&exe, Duration::from_secs(90)) { return Err(format!("{} is still busy. Close it, then try again.", app.name)); }
    for folder in [&places.menu, &places.desktop] { shell::unlink(&shell::links(folder, app.name)); }
    if let Some(startup) = app.startup.as_ref().filter(|_| starts_with_windows(app)) { let _ = shell::set_startup(startup.entry, None); }
    let old = exe.with_extension("old.exe");
    for _ in 0..20 { if (!exe.exists() || std::fs::remove_file(&exe).is_ok()) && (!old.exists() || std::fs::remove_file(&old).is_ok()) { break; } std::thread::sleep(Duration::from_millis(150)); }
    if exe.exists() { return Err(format!("Windows still holds on to {}. Restart the PC and try again.", app.name)); }
    if let Some(folder) = exe.parent() { let _ = std::fs::remove_dir(folder); }
    let mut here = Installed::load(&places.root);
    here.links.remove(app.id);
    here.save(&places.root).map_err(crate::words::disk)
}

/// Takes everything away. The last bits go when this program has ended.
pub fn remove_all(personal: bool) -> Result<(), String> {
    let places = places::get();
    recover()?;
    let here = Installed::load(&places.root);
    for app in APPS.iter().filter(|app| here.apps.contains_key(app.id)) { if let Some(why) = running::busy(app) { return Err(format!("{why} Close it first.")); } }
    for id in here.apps.keys() { remove(id)?; }
    tell("Removing Frostysuite".into(), false);
    // An app with its own installer stays, and so do the ways to open it.
    for (id, list) in &Installed::load(&places.root).links { if !apps::find(id).is_some_and(|app| own_installed(app).is_some()) { shell::unlink(list); } }
    if personal && places.personal.exists() { std::fs::remove_dir_all(&places.personal).map_err(|_| "The settings could not be deleted, a program still uses them. The apps are gone. Try again.")?; }
    if !shell::unregister() { return Err("Windows did not let go of the entry in its list of apps. Try again.".into()); }
    let _ = Installed::forget(&places.root);
    let _ = std::fs::remove_dir_all(places.new());
    let _ = std::fs::remove_dir_all(places.old());
    let _ = std::fs::remove_file(places.own().join("swap.json"));
    crate::leave::begin().map_err(|_| "Almost done. Only the folder of Frostysuite itself is left, it can be deleted by hand.".into())
}

/// `--update`: no window, no sound, and it ends by itself. 0: all good, 1: did not work, 2: waits until the app is closed.
pub fn quiet(now: bool) -> i32 {
    let places = places::get();
    if !places.exe().is_file() { return 0; }
    let Some(_lock) = lock(Duration::ZERO) else { return 0 };
    running::slow();
    if recover().is_err() { return 1; }
    let here = Installed::load(&places.root);
    let Some(suite) = here.suite.clone() else { return 0 };
    let time = state::now();
    let mut result = 0;
    let mut offers = Offers::new();
    if now || here.checked > time || time - here.checked >= PAUSE {
        match release::ours() {
            Ok(found) => offers = found,
            Err(Fail::Nothing) => {}
            Err(Fail::Say(_)) => result = 1,
        }
        // Without an answer the next call may try again right away.
        if result == 0 { let mut here = here.clone(); here.checked = time; let _ = here.save(&places.root); }
    }
    // What was downloaded earlier goes in without asking GitHub again.
    if offers.is_empty() {
        for (id, staged) in waiting() {
            offers.insert(id, Ok(Offer { version: staged.version, address: String::new(), repo: net::SUITE, asset: Asset { size: staged.size, sha256: staged.sha256 }, unpacked: staged.unpacked }));
        }
    }
    let versions = [(SELF, Some(suite))].into_iter().chain(APPS.iter().map(|app| (app.id, here.apps.get(app.id).map(|part| part.version.clone()))));
    for (id, version) in versions {
        let (Some(version), Some(Ok(offer))) = (version, offers.get(id)) else { continue };
        if !state::newer(&offer.version, &version) || here.refused.get(id) == Some(&offer.asset.sha256) { continue; }
        let done = match apps::find(id) { Some(app) => one(app, offer, None), None => renew(offer).map(|_| Done::Yes) };
        match done {
            Ok(Done::Yes) => {}
            Ok(Done::Waits(_)) => result = result.max(2),
            Err(_text) => { #[cfg(debug_assertions)] eprintln!("{id}: {_text}"); result = 1; }
        }
    }
    result
}
