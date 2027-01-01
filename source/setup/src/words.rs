//! What people read when something goes wrong.
use std::io::Error;

pub const BLOCKED: &str = "Windows Security removed a file of this version, so it was not installed. It does that with new apps it does not know yet. If you trust it, allow the file under Protection history in Windows Security, then try again.";

/// Whether Windows Security said no.
pub fn blocked(error: &Error) -> bool { matches!(error.raw_os_error(), Some(225 | 226)) }

pub fn disk(error: Error) -> String {
    match error.raw_os_error() {
        Some(39 | 112) => "There is not enough room on the disk. Free some space and try again.".into(),
        Some(225 | 226) => BLOCKED.into(),
        Some(5 | 32 | 33) => "A file is in use or locked. Close the app and try again.".into(),
        _ => "The disk did not take the files. Nothing was changed. Try again.".into(),
    }
}

/// Test builds can pretend that the disk is full after so many bytes.
pub fn full_disk_test(_written: u64) -> std::io::Result<()> {
    if crate::places::test("FULL").and_then(|text| text.parse().ok()).is_some_and(|most: u64| _written > most) { return Err(Error::from_raw_os_error(112)); }
    Ok(())
}
