//! Shows the film to friends on Discord: opens our small Chat window beside it. The two presses in the call (call, share
//! screen) are the person's own, and Chat leads through them. Chat is not part of every installation.
use axum::{http::StatusCode, response::{IntoResponse, Response}, routing::{get, post}, Json, Router};
use std::{os::windows::process::CommandExt, path::PathBuf, process::{Command, Stdio}, time::{Duration, Instant}};
use windows::core::HSTRING;
use windows::Win32::{Foundation::CloseHandle, System::Threading::{OpenEventW, SYNCHRONIZATION_SYNCHRONIZE}, UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY}};

const DETACHED: u32 = 0x0000_0008;

/// Test builds can use another Chat, with words of its own: a path and then the words, one in each line.
fn stand_in() -> Option<Vec<String>> {
    if !cfg!(debug_assertions) { return None; }
    std::env::var("FROSTY_CHAT").ok().map(|text| text.lines().map(Into::into).collect())
}

/// Beside the companion's own folder: frostysuite/chat.
fn program() -> Option<PathBuf> {
    let path = match stand_in() {
        Some(words) => PathBuf::from(words.first()?),
        None => std::env::current_exe().ok()?.parent()?.parent()?.join("chat").join("Chat.exe"),
    };
    path.is_file().then_some(path)
}

/// Chat holds this name as long as the film is shared.
fn sharing() -> bool {
    let name = if stand_in().is_some() { "frosty-chat-live-test" } else { "frosty-chat-live" };
    unsafe { OpenEventW(SYNCHRONIZATION_SYNCHRONIZE, false, &HSTRING::from(name)).map(|handle| { let _ = CloseHandle(handle); }).is_ok() }
}

async fn about() -> Response { Json(serde_json::json!({ "here": program().is_some(), "sharing": sharing() })).into_response() }

fn start(dark: bool) -> Result<(), String> {
    let program = program().ok_or("Chat is not on this PC.")?;
    let mut command = Command::new(&program);
    command.args(stand_in().into_iter().flatten().skip(1)).arg("--share");
    // At night the other screens are dark, so there it would not be seen.
    if dark { command.arg("--same-screen"); }
    if let Some(folder) = program.parent() { command.current_dir(folder); }
    unsafe { let _ = AllowSetForegroundWindow(ASFW_ANY); }
    let mut child = command.creation_flags(DETACHED).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|_| "Chat did not start. Windows Security may have stopped it.")?;
    // One that is open already takes over, then the second one ends at once and without trouble.
    let begin = Instant::now();
    while begin.elapsed() < Duration::from_millis(1500) {
        match child.try_wait() {
            Ok(Some(code)) if code.success() => return Ok(()),
            Ok(Some(_)) => return Err("Chat closed again right away. Try once more.".into()),
            _ => std::thread::sleep(Duration::from_millis(30)),
        }
    }
    Ok(())
}

async fn open() -> Response {
    match tokio::task::spawn_blocking(|| start(crate::night::is_on())).await {
        Ok(Ok(())) => StatusCode::NO_CONTENT.into_response(),
        Ok(Err(text)) => (StatusCode::CONFLICT, text).into_response(),
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "Chat could not be opened.").into_response(),
    }
}

pub fn routes() -> Router { Router::new().route("/", get(about)).route("/share", post(open)) }
