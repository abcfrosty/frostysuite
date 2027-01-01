#![windows_subsystem = "windows"]
// Stands in for the companion, the player and Clipper in the tests. What it does depends on its file name.
use std::{os::windows::process::CommandExt, io::{Read, Write}, net::TcpListener, path::PathBuf};
fn main() {
    let me = std::env::current_exe().unwrap();
    let name = me.file_name().unwrap().to_string_lossy().to_lowercase();
    let words: Vec<String> = std::env::args().skip(1).collect();
    let base = PathBuf::from(std::env::var("FROSTY_SETUP_BASE").unwrap());
    let log = |text: &str| { let _ = std::fs::OpenOptions::new().create(true).append(true).open(base.join("log.txt")).unwrap().write_all(format!("{name} {text}\n").as_bytes()); };
    log(&words.join(" "));
    if name == "clipper.exe" {
        // Like the real one: sets itself up, keeps its own startup entry, and lives on until it is told to go.
        let home = base.join("Programs").join("Clipper");
        let (place, stop) = (home.join("Clipper.exe"), base.join("clipper-stops"));
        let run = format!("HKCU\\Software\\{}\\Run", std::env::var("FROSTY_SETUP_KEY").unwrap());
        let reg = |words: &[&str]| { let _ = std::process::Command::new("reg").args(words).creation_flags(0x0800_0000).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status(); };
        if words.iter().any(|word| word == "--uninstall") {
            std::fs::write(&stop, "").unwrap();
            reg(&["delete", &run, "/v", "Clipper", "/f"]);
            return;
        }
        if me != place { let _ = std::fs::remove_file(&stop); std::fs::create_dir_all(&home).unwrap(); std::fs::copy(&me, &place).unwrap(); std::fs::write(home.join("Clipper.old.exe"), "old").unwrap(); }
        match words.iter().position(|word| word == "--startup").map(|at| words[at + 1].as_str()) {
            Some("on") => reg(&["add", &run, "/v", "Clipper", "/d", &format!("\"{}\" --autostart", place.display()), "/f"]),
            Some("off") => reg(&["delete", &run, "/v", "Clipper", "/f"]),
            _ => {}
        }
        if me != place { let _ = std::process::Command::new(&place).arg("--stay").creation_flags(0x0800_0008).spawn(); return; }
        if words.iter().any(|word| word == "--stay") { for _ in 0..600 { if stop.exists() { std::thread::sleep(std::time::Duration::from_millis(900)); return; } std::thread::sleep(std::time::Duration::from_millis(100)); } }
    } else if name == "frosty-companion.exe" && words.is_empty() {
        let port: u16 = std::env::var("FROSTY_SETUP_PORT").unwrap().parse().unwrap();
        for stream in TcpListener::bind(("127.0.0.1", port)).unwrap().incoming() {
            let mut stream = stream.unwrap();
            let _ = stream.read(&mut [0; 2048]);
            let body = format!("{{\"on\":{},\"screens\":[]}}", base.join("night").exists());
            let _ = write!(stream, "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\n\r\n{body}", body.len());
        }
    } else if name == "stremiosetup.exe" {
        // Somebody clicks through it for a moment
        std::thread::sleep(std::time::Duration::from_secs(3));
        let home = base.join("Programs").join("Stremio");
        std::fs::create_dir_all(&home).unwrap();
        std::fs::copy(&me, home.join("stremio-shell-ng.exe")).unwrap();
    } else if name == "obs studiosetup.exe" {
        // Clipper must not be there before it.
        log(if base.join("Programs/Clipper/Clipper.exe").exists() { "too late" } else { "in time" });
        std::thread::sleep(std::time::Duration::from_secs(3));
        if base.join("skip-obs").exists() { std::thread::sleep(std::time::Duration::from_secs(60)); return; }
        let home = base.join("Program Files/obs-studio/bin/64bit");
        std::fs::create_dir_all(&home).unwrap();
        std::fs::copy(&me, home.join("obs64.exe")).unwrap();
    } else if name == "stremio-shell-ng.exe" || words.iter().any(|word| word == "--sleep") {
        std::thread::sleep(std::time::Duration::from_secs(120));
    }
}
