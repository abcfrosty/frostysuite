//! Frostysuite: one program that installs, updates and removes the Frosty apps. Nothing of it stays running.
#![cfg_attr(not(test), windows_subsystem = "windows")]

mod apps;
mod leave;
mod net;
mod pack;
mod places;
mod release;
mod running;
mod shell;
mod state;
mod swap;
mod window;
mod words;
mod work;

use std::time::Duration;

pub fn version() -> &'static str {
    static VERSION: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    VERSION.get_or_init(|| places::test("VERSION").unwrap_or(env!("CARGO_PKG_VERSION").into()))
}

fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let has = |word: &str| words.iter().any(|given| given == word);
    let process = || words.get(1).and_then(|text| text.parse().ok()).unwrap_or(0);
    running::stand_aside();
    match words.first().map(String::as_str) {
        // A new version shows with this that it starts at all.
        Some("--check") => std::process::exit(if places::test("CHECK").as_deref() == Some("bad") { 1 } else { 0 }),
        Some("--update") => std::process::exit(work::quiet(has("--now"))),
        Some("--end") => return leave::end(process(), words.get(2).map(String::as_str).unwrap_or_default().as_ref()),
        Some("--uninstall") if has("--quiet") => {
            let result = work::lock(Duration::from_secs(60)).ok_or(String::new()).and_then(|_lock| work::remove_all(false));
            std::process::exit(if result.is_ok() { 0 } else { 1 });
        }
        Some("--after") => running::wait(process(), Duration::from_secs(10)),
        #[cfg(debug_assertions)]
        Some("--do") => return test_do(&words[1..]),
        _ => {}
    }
    window::run(has("--uninstall"));
}

/// Test builds can press the buttons without a window.
#[cfg(debug_assertions)]
fn test_do(words: &[String]) {
    let ids: Vec<String> = words.iter().skip(1).filter(|word| !word.starts_with("--")).cloned().collect();
    if let Some(picked) = places::test("PICK") { if let Err(text) = places::choose(picked.as_ref()) { println!("folder: {text}"); return; } }
    let has = |word: &str| words.iter().any(|given| given == word);
    let choice = work::Choice { menu: !has("--no-menu"), desktop: has("--desktop"), startup: has("--startup") };
    let Some(_lock) = work::lock(Duration::from_secs(5)) else { println!("locked"); return };
    let result = match words[0].as_str() {
        "install" => {work::look(); work::install(&ids, has("--all"), &ids.iter().map(|id| (id.clone(), choice)).collect()); Ok(()) }
        "remove" => work::remove(&ids[0]),
        "remove-all" => work::remove_all(words.iter().any(|word| word == "--personal")),
        "choose" => apps::find(&ids[0]).map_or(Ok(()), |app| work::choose(app, choice)),
        "look" => { println!("{}", serde_json::to_string(&work::Choice::now(apps::find(&ids[0]).unwrap())).unwrap()); Ok(()) }
        _ => Err("?".into()),
    };
    let status = work::status();
    if let Some(text) = &status.trouble { println!("trouble: {text}"); }
    for (id, (text, _)) in &status.notes { println!("{id}: {text}"); }
    if let Err(text) = result { println!("error: {text}"); }
}
