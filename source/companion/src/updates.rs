//! Keeps the apps up to date without anybody doing something: now and then the installer is started quietly, and it
//! does the rest (it asks at most every few hours, checks what it downloads and swaps only what nobody uses).
//! Without the installer beside us, as on the PC this is built on, nothing happens.
use std::{os::windows::process::CommandExt, path::PathBuf, process::{Command, Stdio}, time::{Duration, Instant}};

const FIRST: Duration = Duration::from_secs(4 * 60);
const AGAIN: Duration = Duration::from_secs(60 * 60);
const LOOK: Duration = Duration::from_secs(20);
/// A moment for the player to end, so its files are free.
const CLOSED: Duration = Duration::from_secs(8);
const DETACHED: u32 = 0x8;

fn installer() -> Option<PathBuf> {
    let here = std::env::current_exe().ok()?;
    Some(here.parent()?.parent()?.join("Frostysuite.exe")).filter(|path| path.is_file())
}

/// When to ask next: an hour after the last time, or right after Movies was closed.
struct Clock { next: Instant, open: bool }

impl Clock {
    fn due(&mut self, now: Instant, open: bool) -> bool {
        if self.open && !open { self.next = self.next.min(now + CLOSED); }
        self.open = open;
        // While a film may be running nothing is downloaded and nothing is swapped.
        if open || now < self.next { return false; }
        self.next = now + AGAIN;
        true
    }
}

pub fn start() {
    if installer().is_none() { return; }
    std::thread::spawn(|| {
        let mut clock = Clock { next: Instant::now() + FIRST, open: false };
        loop {
            std::thread::sleep(LOOK);
            if !clock.due(Instant::now(), crate::apps::is_open()) || crate::night::is_on() { continue; }
            let Some(path) = installer() else { return };
            // On its own: it ends this program when the companion itself gets a new version.
            let _ = Command::new(path).arg("--update").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(DETACHED).spawn();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_when_nobody_watches() {
        let start = Instant::now();
        let at = |seconds| start + Duration::from_secs(seconds);
        let mut clock = Clock { next: at(240), open: false };
        assert!(!clock.due(at(20), false));
        assert!(clock.due(at(240), false));
        assert!(!clock.due(at(260), false));
        // Movies is open for longer than the hour: nothing, until it is closed
        assert!(!clock.due(at(300), true));
        assert!(!clock.due(at(9000), true));
        assert!(!clock.due(at(9020), false) || clock.next > at(9020));
        // Closed early: soon after, not an hour later
        let mut clock = Clock { next: at(3600), open: true };
        assert!(!clock.due(at(100), false));
        assert!(clock.due(at(120), false));
        assert!(!clock.due(at(140), false));
    }
}
