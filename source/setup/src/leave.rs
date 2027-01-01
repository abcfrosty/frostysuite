//! A program cannot delete itself while it runs. So a copy in the folder for temporary files does the last bit,
//! and Windows deletes that copy when the last one who holds it has ended.
use crate::{places, running, state};
use std::{os::windows::process::CommandExt, path::Path, process::{Command, Stdio}, time::{Duration, Instant}};
use windows::core::HSTRING;
use windows::Win32::Foundation::GENERIC_READ;
use windows::Win32::Security::SECURITY_ATTRIBUTES;
use windows::Win32::Storage::FileSystem::{CreateFileW, FILE_FLAG_DELETE_ON_CLOSE, FILE_SHARE_DELETE, FILE_SHARE_READ, OPEN_EXISTING};

pub fn begin() -> std::io::Result<()> {
    let folder = places::test("BASE").map_or_else(std::env::temp_dir, Into::into);
    let copy = folder.join(format!("Frostysuite-end-{}.exe", state::mark()));
    std::fs::copy(std::env::current_exe()?, &copy)?;
    let pass_on = SECURITY_ATTRIBUTES { nLength: size_of::<SECURITY_ATTRIBUTES>() as u32, bInheritHandle: true.into(), ..Default::default() };
    // Held until this program ends. The copy holds it too from its start on.
    let _held = unsafe { CreateFileW(&HSTRING::from(copy.as_os_str()), GENERIC_READ.0, FILE_SHARE_READ | FILE_SHARE_DELETE, Some(&pass_on), OPEN_EXISTING, FILE_FLAG_DELETE_ON_CLOSE, None) }?;
    Command::new(&copy).args(["--end", &std::process::id().to_string()]).arg(&places::get().root).current_dir(folder).creation_flags(running::HIDDEN).spawn()?;
    Ok(())
}

/// Runs in the copy. Only touches what is ours by name, and the folder itself only when it is empty.
pub fn end(process: u32, root: &Path) {
    running::wait(process, Duration::from_secs(24 * 3600));
    let (own, exe) = (root.join(places::OWN), root.join(places::EXE));
    if !root.is_absolute() || !own.is_dir() { return; }
    let begin = Instant::now();
    loop {
        let _ = std::fs::remove_file(&exe);
        let _rest = std::fs::remove_dir_all(&own);
        #[cfg(debug_assertions)] if let (Err(why), Some(base)) = (&_rest, places::test("BASE")) { let _ = std::fs::write(Path::new(&base).join("end.txt"), format!("{why:?} {:?} {:?}", begin.elapsed(), std::fs::read_dir(&own).map(|all| all.flatten().map(|one| one.file_name()).collect::<Vec<_>>()))); }
        let _ = std::fs::remove_dir(root);
        // The browser part of the window needs a moment to end.
        if (!exe.exists() && !own.exists()) || begin.elapsed() > Duration::from_secs(30) { break; }
        std::thread::sleep(Duration::from_millis(300));
    }
    // Something of Windows' own holds the copy a moment longer than the copy itself runs, on a busy PC some seconds.
    // Whoever holds it last has to come after that, and this does nothing but wait.
    let system = std::env::var("SystemRoot").unwrap_or("C:\\Windows".into());
    let _ = Command::new(format!("{system}\\System32\\ping.exe")).args(["-n", "20", "127.0.0.1"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(running::HIDDEN).spawn();
}
