//! Windows gives a program from the Store, and everything that one starts, a private copy of the AppData folder. Opened
//! from inside such an app, Movies would find none of its settings there and ask for the login again. So then the
//! companion hands itself to the desktop, which starts it the way a double click does.
use std::os::windows::{ffi::OsStrExt, fs::OpenOptionsExt, io::AsRawHandle};
use windows::{
    core::{Interface, BSTR},
    Win32::{
        Foundation::HANDLE,
        Storage::FileSystem::{GetFinalPathNameByHandleW, FILE_FLAG_DELETE_ON_CLOSE, FILE_NAME_NORMALIZED},
        System::{Variant::VARIANT, Com::{CoAllowSetForegroundWindow, CoCreateInstance, CoInitializeEx, IDispatch, IServiceProvider, CLSCTX_LOCAL_SERVER, COINIT_APARTMENTTHREADED}},
        UI::Shell::{IShellBrowser, IShellDispatch2, IShellFolderViewDual, IShellWindows, SID_STopLevelBrowser, ShellWindows, SVGIO_BACKGROUND, SWC_DESKTOP, SWFO_NEEDDISPATCH},
    },
};

/// Keeps a start that changes nothing from going round for ever.
const DONE: &str = "--outside";

fn is_private(path: &str) -> bool {
    let path = path.to_ascii_lowercase();
    path.contains("\\packages\\") && path.contains("\\localcache\\")
}

/// Where a file written now really lands.
fn landing() -> Option<String> {
    let path = crate::data_dir().join(format!("where-{}", std::process::id()));
    let file = std::fs::OpenOptions::new().write(true).create_new(true).access_mode(0x4001_0000).custom_flags(FILE_FLAG_DELETE_ON_CLOSE.0).open(&path).ok()?;
    let mut text = [0u16; 2048];
    let length = unsafe { GetFinalPathNameByHandleW(HANDLE(file.as_raw_handle()), &mut text, FILE_NAME_NORMALIZED) } as usize;
    (length > 0 && length < text.len()).then(|| String::from_utf16_lossy(&text[..length]))
}

/// Asks the desktop to open a program.
fn hand_over(program: &std::path::Path, words: &str) -> windows::core::Result<()> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let windows: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_LOCAL_SERVER)?;
        let mut handle = 0;
        let desktop = windows.FindWindowSW(&VARIANT::from(0i32), &VARIANT::default(), SWC_DESKTOP, &mut handle, SWFO_NEEDDISPATCH)?;
        let browser: IShellBrowser = desktop.cast::<IServiceProvider>()?.QueryService(&SID_STopLevelBrowser)?;
        let background: IDispatch = browser.QueryActiveShellView()?.GetItemObject(SVGIO_BACKGROUND)?;
        let shell: IShellDispatch2 = background.cast::<IShellFolderViewDual>()?.Application()?.cast()?;
        // Only a program somebody just clicked may put a window in front, so it passes that on.
        let _ = CoAllowSetForegroundWindow(&shell, None);
        let program = BSTR::from_wide(&program.as_os_str().encode_wide().collect::<Vec<_>>());
        shell.ShellExecute(&program, &VARIANT::from(BSTR::from(words)), &VARIANT::default(), &VARIANT::default(), &VARIANT::from(1i32))
    }
}

/// True when another copy does the work, so this one can end.
pub fn left_to_the_desktop() -> bool {
    let words: Vec<String> = std::env::args().skip(1).collect();
    if words.iter().any(|word| word == DONE) || !landing().is_some_and(|path| is_private(&path)) { return false; }
    let Ok(program) = std::env::current_exe() else { return false };
    let line = words.iter().map(|word| format!("\"{}\"", word.replace('"', ""))).chain([DONE.to_string()]).collect::<Vec<_>>().join(" ");
    hand_over(&program, &line).is_ok()
}

/// Only in test builds: says where this copy lands, and then where one lands that the desktop started.
#[cfg(debug_assertions)]
pub fn report() -> bool {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let [which, file, ..] = &words[..] else { return false };
    if which != "--where" { return false; }
    let asked = words.iter().any(|word| word == DONE);
    let _ = std::fs::write(format!("{file}.{}", if asked { "desktop" } else { "here" }), landing().unwrap_or_default());
    if !asked {
        let result = hand_over(&std::env::current_exe().unwrap_or_default(), &format!("--where \"{file}\" {DONE}"));
        let _ = std::fs::write(format!("{file}.result"), format!("{result:?}"));
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_a_private_copy() {
        assert!(is_private(r"\\?\C:\Users\me\AppData\Local\Packages\Some.App_1\LocalCache\Roaming\frostysuite\companion\where-1"));
        assert!(!is_private(r"\\?\C:\Users\me\AppData\Roaming\frostysuite\companion\where-1"));
        let here = landing().unwrap();
        println!("lands in {here}");
        assert!(here.to_ascii_lowercase().contains("frostysuite"));
    }
}
