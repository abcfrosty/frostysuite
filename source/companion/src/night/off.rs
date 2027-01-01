//! Turns the PC off after somebody fell asleep. There is a minute to say no, and touching the mouse or a key says no too.
use axum::{http::StatusCode, routing::{get, post}, Json, Router};
use serde_json::{json, Value};
use std::{os::windows::process::CommandExt, process::Command, sync::Mutex, time::{Duration, Instant}};
use windows::Win32::{Foundation::POINT, UI::{Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO}, WindowsAndMessaging::GetCursorPos}};

const WAIT: Duration = Duration::from_secs(60);
const NO_WINDOW: u32 = 0x0800_0000;

struct Plan { at: Instant, number: u64 }
/// What is planned, and how many there were so far.
static PLAN: Mutex<(Option<Plan>, u64)> = Mutex::new((None, 0));

fn plan() -> std::sync::MutexGuard<'static, (Option<Plan>, u64)> { PLAN.lock().unwrap_or_else(|broken| broken.into_inner()) }

/// A mouse on a table trembles a little by itself. That must not keep the PC on all night.
const TREMBLE: i32 = 25;

/// When something was last used, in Windows' own clock, and where the pointer is.
type Touch = (u32, i32, i32);
fn touched() -> Touch {
    let mut info = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    let mut at = POINT::default();
    unsafe { let _ = GetLastInputInfo(&mut info); let _ = GetCursorPos(&mut at); }
    (info.dwTime, at.x, at.y)
}

/// Whether somebody is there. `last` is the look before this one, `start` the first one.
fn awake(start: Touch, last: Touch, now: Touch) -> bool {
    if now.0 == last.0 { return false; }
    // The pointer stayed exactly where it was, so it was a key, a click or the wheel.
    if (now.1, now.2) == (last.1, last.2) { return true; }
    (now.1 - start.1).abs().max((now.2 - start.2).abs()) > TREMBLE
}

fn left() -> Value { json!({ "seconds": plan().0.as_ref().map(|plan| plan.at.saturating_duration_since(Instant::now()).as_secs_f64().ceil() as u64) }) }

fn cancel() { plan().0 = None; }

/// Nothing is forced: a program with unsaved work keeps the PC on and asks, the way it always does.
fn turn_off() -> std::io::Result<()> {
    if cfg!(debug_assertions) { eprintln!("the PC would turn off now"); return Ok(()); }
    let windows = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    Command::new(std::path::Path::new(&windows).join("System32").join("shutdown.exe")).args(["/s", "/hybrid", "/t", "0"]).creation_flags(NO_WINDOW).spawn().map(|_| ())
}

fn begin(wait: Duration, touched: fn() -> Touch, off: fn() -> std::io::Result<()>) {
    let number = {
        let mut plan = plan();
        plan.1 += 1;
        plan.0 = Some(Plan { at: Instant::now() + wait, number: plan.1 });
        plan.1
    };
    tokio::spawn(async move {
        let start = touched();
        let mut last = start;
        loop {
            tokio::time::sleep(Duration::from_millis(200)).await;
            let mut plan = plan();
            let Some(mine) = plan.0.as_ref().filter(|plan| plan.number == number) else { return };
            let now = touched();
            if awake(start, last, now) { plan.0 = None; return; }
            last = now;
            if Instant::now() < mine.at { continue; }
            plan.0 = None;
            drop(plan);
            if let Err(error) = off() { eprintln!("{error}"); }
            return;
        }
    });
}

pub fn routes() -> Router {
    Router::new()
        .route("/", get(|| async { Json(left()) }))
        .route("/start", post(|| async { begin(WAIT, touched, turn_off); Json(left()) }))
        .route("/cancel", post(|| async { cancel(); StatusCode::NO_CONTENT }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering::SeqCst};

    static OFF: AtomicU32 = AtomicU32::new(0);
    static TOUCH: AtomicU32 = AtomicU32::new(0);

    #[test]
    fn a_trembling_mouse_is_nobody() {
        let start = (10, 500, 500);
        assert!(!awake(start, start, start));
        assert!(!awake(start, start, (11, 502, 499)));
        assert!(awake(start, (11, 502, 499), (12, 540, 499)));
        assert!(awake(start, (11, 502, 499), (12, 502, 499)));
    }

    #[tokio::test]
    async fn only_when_nobody_says_no() {
        let begin = || super::begin(Duration::from_millis(500), || (TOUCH.load(SeqCst), 0, 0), || { OFF.fetch_add(1, SeqCst); Ok(()) });
        let wait = |ms| tokio::time::sleep(Duration::from_millis(ms));
        begin();
        assert_eq!(left()["seconds"], 1);
        cancel();
        wait(900).await;
        assert_eq!(OFF.load(SeqCst), 0);
        begin();
        wait(100).await;
        TOUCH.fetch_add(1, SeqCst);
        wait(900).await;
        assert_eq!((OFF.load(SeqCst), left()["seconds"].is_null()), (0, true));
        begin();
        begin(); // asked twice still turns off once
        wait(1000).await;
        assert_eq!((OFF.load(SeqCst), left()["seconds"].is_null()), (1, true));
    }
}
