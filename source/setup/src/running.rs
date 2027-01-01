//! What runs right now, and how the Movies companion is ended.
use crate::{apps::{App, Kind}, places};
use std::{io::{Read, Write}, net::{SocketAddr, TcpStream}, os::windows::process::CommandExt, path::{Path, PathBuf}, process::{Command, Stdio}, time::{Duration, Instant}};
use windows::core::PWSTR;
use windows::Wdk::System::Threading::{NtQueryInformationProcess, ProcessCommandLineInformation};
use windows::Win32::Foundation::{CloseHandle, HANDLE, UNICODE_STRING};
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::Threading::{GetCurrentProcess, SetPriorityClass, PROCESS_MODE_BACKGROUND_BEGIN, PROCESS_MODE_BACKGROUND_END, OpenProcess, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject, PROCESS_ACCESS_RIGHTS, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE};

pub const HIDDEN: u32 = 0x0800_0000;
const DETACHED: u32 = 0x8;
const PLAYER: &str = "stremio-shell-ng.exe";

struct Handle(HANDLE);
impl Drop for Handle { fn drop(&mut self) { unsafe { let _ = CloseHandle(self.0); } } }

fn open(process: u32, rights: PROCESS_ACCESS_RIGHTS) -> Option<Handle> { unsafe { OpenProcess(rights, false, process).ok().map(Handle) } }

/// Every running program with this file name.
fn named(name: &str) -> Vec<u32> {
    let mut found = vec![];
    unsafe {
        let Ok(list) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).map(Handle) else { return found };
        let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(list.0, &mut entry).is_ok();
        while more {
            let length = entry.szExeFile.iter().position(|letter| *letter == 0).unwrap_or(entry.szExeFile.len());
            if String::from_utf16_lossy(&entry.szExeFile[..length]).eq_ignore_ascii_case(name) { found.push(entry.th32ProcessID); }
            more = Process32NextW(list.0, &mut entry).is_ok();
        }
    }
    found
}

fn file_of(process: &Handle) -> Option<PathBuf> {
    unsafe {
        let mut text = vec![0u16; 32 * 1024];
        let mut length = text.len() as u32;
        QueryFullProcessImageNameW(process.0, PROCESS_NAME_WIN32, PWSTR(text.as_mut_ptr()), &mut length).ok()?;
        Some(String::from_utf16_lossy(&text[..length as usize]).into())
    }
}

/// The command a program was started with.
fn started_with(process: u32) -> Option<String> {
    let handle = open(process, PROCESS_QUERY_LIMITED_INFORMATION)?;
    unsafe {
        // u64 keeps the buffer aligned for the UNICODE_STRING at its start. The text follows right behind it.
        let mut buffer = vec![0u64; 9 * 1024];
        let mut length = 0;
        if NtQueryInformationProcess(handle.0, ProcessCommandLineInformation, buffer.as_mut_ptr().cast(), (buffer.len() * 8) as u32, &mut length).is_err() { return None; }
        let text = &*buffer.as_ptr().cast::<UNICODE_STRING>();
        if text.Buffer.is_null() { return None; }
        Some(String::from_utf16_lossy(std::slice::from_raw_parts(text.Buffer.0, text.Length as usize / 2)))
    }
}

pub fn same(one: &Path, two: &Path) -> bool {
    match (std::fs::canonicalize(one), std::fs::canonicalize(two)) {
        (Ok(one), Ok(two)) => one.to_string_lossy().to_lowercase() == two.to_string_lossy().to_lowercase(),
        _ => false,
    }
}

/// Running copies of exactly this file. A program of the same name somewhere else is none of our business.
fn copies(exe: &Path) -> Vec<u32> {
    let name = exe.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    named(&name).into_iter().filter(|process| open(*process, PROCESS_QUERY_LIMITED_INFORMATION).and_then(|handle| file_of(&handle)).is_some_and(|path| same(&path, exe))).collect()
}

/// Night mode darkens the screens, so the program that lights them up again must not go away now.
fn night() -> bool {
    let port = places::get().port;
    let Ok(mut stream) = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(500)) else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(6)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let mut answer = vec![];
    // In one piece, so nobody answers to half a question.
    let asked = stream.write_all(format!("GET /night/state HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").as_bytes()).is_ok();
    let whole = asked && stream.take(256 * 1024).read_to_end(&mut answer).is_ok();
    let answer = String::from_utf8_lossy(&answer);
    #[derive(serde::Deserialize)]
    struct Night { on: bool }
    // From the first bracket on, whether the answer is sent in one piece or in several.
    let body = answer.split_once("\r\n\r\n").map(|(_, body)| body).unwrap_or_default();
    let night = body.find('{').and_then(|begin| serde_json::Deserializer::from_str(&body[begin..]).into_iter::<Night>().next()?.ok());
    // Something is there but does not answer clearly: better wait for another day.
    night.map_or(!whole || answer.starts_with("HTTP/1.1 5"), |night| night.on)
}

/// Why this app must be left alone right now, in words for people.
pub fn busy(app: &App) -> Option<String> {
    let Kind::Pack { program, player_page, .. } = &app.kind else { return None };
    if !player_page { return copies(&places::get().root.join(program)).first().map(|_| format!("{} is open right now.", app.name)); }
    let page = format!("--webui-url=http://127.0.0.1:{}/", places::get().port);
    if named(PLAYER).into_iter().any(|process| started_with(process).is_some_and(|line| line.contains(&page))) { return Some(format!("{} is open right now.", app.name)); }
    // Somebody just clicked it, the window is about to come.
    if copies(&places::get().root.join(program)).into_iter().any(|process| started_with(process).is_some_and(|line| line.contains("--open"))) { return Some(format!("{} is just opening.", app.name)); }
    night().then(|| "Night mode is on right now.".to_string())
}

/// Waits until nothing runs from this file any more. Gone means gone for a moment, because one copy may hand over to another.
pub fn ended(exe: &Path, most: Duration) -> bool {
    let begin = Instant::now();
    let mut quiet = 0;
    while begin.elapsed() < most {
        quiet = if copies(exe).is_empty() { quiet + 1 } else { 0 };
        if quiet == 5 { return true; }
        std::thread::sleep(Duration::from_millis(150));
    }
    false
}
pub fn runs(exe: &Path) -> bool { !copies(exe).is_empty() }

/// Ends the app's program in the background. Says whether it was running, so it can be started again.
pub fn end(program: &Path) -> Result<bool, String> {
    if copies(program).is_empty() { return Ok(false); }
    // Gives every screen its own light back first.
    if let Ok(mut child) = Command::new(program).arg("--restore").creation_flags(HIDDEN).spawn() {
        let begin = Instant::now();
        while matches!(child.try_wait(), Ok(None)) && begin.elapsed() < Duration::from_secs(15) { std::thread::sleep(Duration::from_millis(30)); }
        let _ = child.kill();
    }
    for process in copies(program) {
        let Some(handle) = open(process, PROCESS_TERMINATE | PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION) else { continue };
        // Asked again with the handle in hand, because Windows gives old numbers to new programs.
        if !file_of(&handle).is_some_and(|path| same(&path, program)) { continue; }
        unsafe {
            let _ = TerminateProcess(handle.0, 0);
            WaitForSingleObject(handle.0, 5000);
        }
    }
    if copies(program).is_empty() { Ok(true) } else { Err("The app does not close. Restart the PC and try again.".into()) }
}

/// Windows does not delete a folder while a program stands in it, and programs stand where the one that started them stood.
/// So this stands in the person's own folder, and nothing it starts holds on to a folder that has to go later.
pub fn stand_aside() {
    let _ = std::env::var_os("USERPROFILE").is_some_and(|home| std::env::set_current_dir(home).is_ok());
}

/// Starts a program that lives on when this one ends, with nothing left between the two.
pub fn begin(program: &Path, words: &[&str]) -> std::io::Result<()> {
    Command::new(program).args(words).creation_flags(DETACHED).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map(drop)
}

pub fn start_again(program: &Path) {
    let _ = begin(program, &[]);
}

/// Waits until a program is gone.
pub fn wait(process: u32, most: Duration) {
    if let Some(handle) = open(process, PROCESS_SYNCHRONIZE) { unsafe { WaitForSingleObject(handle.0, most.as_millis() as u32); } }
}

/// The quiet update gives way to everything else on the PC.
pub fn slow() { unsafe { let _ = SetPriorityClass(GetCurrentProcess(), PROCESS_MODE_BACKGROUND_BEGIN); } }
/// For the short moment of the exchange, and so programs started from here are not slow too.
pub fn normal_speed() { unsafe { let _ = SetPriorityClass(GetCurrentProcess(), PROCESS_MODE_BACKGROUND_END); } }
