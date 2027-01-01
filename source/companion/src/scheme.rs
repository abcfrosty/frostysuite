//! Lets a link in any browser open Movies, also when nothing of it runs: Windows starts us for `frostymovies:` links.
//! Such a link can only bring an invitation to watch together, and Movies asks before it joins.
use std::path::Path;
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::{Foundation::ERROR_SUCCESS, System::Registry::{RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ}};

const NAME: &str = "frostymovies";

fn read(path: &str) -> Option<String> {
    let mut text = [0u16; 2048];
    let mut size = size_of_val(&text) as u32;
    let answer = unsafe { RegGetValueW(HKEY_CURRENT_USER, &HSTRING::from(path), PCWSTR::null(), RRF_RT_REG_SZ, None, Some(text.as_mut_ptr().cast()), Some(&mut size)) };
    let length = text.iter().position(|letter| *letter == 0)?;
    (answer == ERROR_SUCCESS).then(|| String::from_utf16_lossy(&text[..length]))
}

fn write(path: &str, name: &str, text: &str) -> bool {
    let bytes: Vec<u8> = text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
    unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(path), &HSTRING::from(name), REG_SZ.0, Some(bytes.as_ptr().cast()), bytes.len() as u32) == ERROR_SUCCESS }
}

/// Tells Windows who opens these links. Only written when it says something else, like after moving to another folder.
fn register(name: &str, exe: &Path) -> bool {
    let key = format!("Software\\Classes\\{name}");
    let command = format!("\"{}\" --join \"%1\"", exe.display());
    let open = format!("{key}\\shell\\open\\command");
    if read(&open).as_deref() == Some(command.as_str()) { return true; }
    write(&key, "", "URL:Movies") && write(&key, "URL Protocol", "") && write(&open, "", &command)
}

pub fn start() {
    // Test builds never touch what the real ones use.
    if cfg!(debug_assertions) { return; }
    if let Ok(exe) = std::env::current_exe() { register(NAME, &exe); }
}

fn decode(text: &str) -> Option<String> {
    let mut bytes = vec![];
    let mut rest = text.as_bytes();
    while let Some((&first, after)) = rest.split_first() {
        if first == b'%' {
            let number = std::str::from_utf8(after.get(..2)?).ok()?;
            bytes.push(u8::from_str_radix(number, 16).ok()?);
            rest = &after[2..];
        } else {
            bytes.push(first);
            rest = after;
        }
    }
    String::from_utf8(bytes).ok()
}

/// The invitation inside such a link. Browsers write it with or without slashes.
pub fn invitation(address: &str) -> Option<String> {
    let (name, rest) = address.split_once(':')?;
    if !name.eq_ignore_ascii_case(NAME) { return None; }
    decode(rest.trim_start_matches('/').strip_prefix("join")?.trim_start_matches('/').strip_prefix('?')?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::System::Registry::RegDeleteTreeW;

    #[test]
    fn reads_the_invitation() {
        let link = "https://two-words.trycloudflare.com/#abcd-abcd-abcd";
        let packed = "https%3A%2F%2Ftwo-words.trycloudflare.com%2F%23abcd-abcd-abcd";
        for start in ["frostymovies:join?", "frostymovies://join?", "frostymovies://join/?", "FrostyMovies:join?"] { assert_eq!(invitation(&format!("{start}{packed}")).as_deref(), Some(link), "{start}"); }
        for bad in ["", "frostymovies:", "frostymovies:open", "other:join?x", "frostymovies:join?%", "frostymovies:join?%zz", "frostymovies:join?%ff"] { assert_eq!(invitation(bad), None, "{bad}"); }
    }

    #[test]
    fn windows_learns_who_opens_them() {
        let name = format!("frostymovies-test-{}", std::process::id());
        let key = format!("Software\\Classes\\{name}");
        assert!(register(&name, Path::new("C:\\A b\\x.exe")));
        assert_eq!(read(&format!("{key}\\shell\\open\\command")).as_deref(), Some("\"C:\\A b\\x.exe\" --join \"%1\""));
        assert!(register(&name, Path::new("C:\\new\\x.exe")));
        assert_eq!(read(&format!("{key}\\shell\\open\\command")).as_deref(), Some("\"C:\\new\\x.exe\" --join \"%1\""));
        unsafe { let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(key)); }
    }
}
