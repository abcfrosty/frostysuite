//! Shortcuts, the entry in Windows' list of apps, and small talk with Windows.
use crate::places;
use std::path::{Path, PathBuf};
use windows::core::{w, Interface, HSTRING, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, ERROR_FILE_NOT_FOUND, ERROR_SUCCESS, HANDLE, HWND, MAX_PATH, WAIT_TIMEOUT};
use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
use windows::Win32::Storage::FileSystem::{GetDiskFreeSpaceExW, GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW, VS_FIXEDFILEINFO};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, STGM_READ, StructuredStorage::PROPVARIANT};
use windows::Win32::System::Registry::*;
use windows::Win32::System::Threading::WaitForSingleObject;
use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, IShellLinkW, FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR, FOS_PICKFOLDERS, SIGDN_FILESYSPATH, PropertiesSystem::IPropertyStore, ShellExecuteExW, ShellExecuteW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellLink, SLGP_RAWPATH};
use windows::Win32::UI::WindowsAndMessaging::*;

pub struct Link<'a> { pub name: &'a str, pub about: &'a str, pub program: PathBuf, pub words: &'a str, pub icon: PathBuf, pub group: &'a str }

fn com() { unsafe { let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED); } }

/// Where a shortcut leads.
fn target(path: &Path) -> Option<PathBuf> {
    com();
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
        link.cast::<IPersistFile>().ok()?.Load(&HSTRING::from(path.as_os_str()), STGM_READ).ok()?;
        let mut text = [0u16; MAX_PATH as usize * 4];
        link.GetPath(&mut text, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32).ok()?;
        let length = text.iter().position(|letter| *letter == 0)?;
        Some(String::from_utf16_lossy(&text[..length]).into())
    }
}

/// Leads into our folder, or to one of our apps that has a folder of its own.
fn ours(path: &Path) -> bool {
    let small = |path: &Path| path.to_string_lossy().to_lowercase();
    let root = small(&places::get().root) + "\\";
    target(path).is_some_and(|target| { let target = small(&target); target.starts_with(&root) || crate::apps::APPS.iter().any(|app| crate::work::own_place(app).is_some_and(|own| small(&own) == target)) })
}

/// Where a shortcut with this name can be.
fn spots(folder: &Path, name: &str) -> [PathBuf; 2] { [folder.join(format!("{name}.lnk")), folder.join(format!("{name} (Frostysuite).lnk"))] }

/// Our shortcuts to an app in this folder, whoever made them.
pub fn links(folder: &Path, name: &str) -> Vec<PathBuf> { spots(folder, name).into_iter().filter(|path| path.exists() && ours(path)).collect() }

/// Makes a shortcut and says where. One of the same name that belongs to somebody else stays as it is.
pub fn link(folder: &Path, link: &Link) -> Result<PathBuf, String> {
    com();
    let path = spots(folder, link.name).into_iter().find(|path| !path.exists() || ours(path)).ok_or("There is another shortcut with this name already.")?;
    let make = || -> windows::core::Result<()> {
        unsafe {
            let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            shell.SetPath(&HSTRING::from(link.program.as_os_str()))?;
            shell.SetArguments(&HSTRING::from(link.words))?;
            shell.SetWorkingDirectory(&HSTRING::from(link.program.parent().unwrap_or(Path::new("")).as_os_str()))?;
            shell.SetIconLocation(&HSTRING::from(link.icon.as_os_str()), 0)?;
            shell.SetDescription(&HSTRING::from(link.about))?;
            if !link.group.is_empty() {
                let store: IPropertyStore = shell.cast()?;
                store.SetValue(&PKEY_AppUserModel_ID, &PROPVARIANT::from(link.group))?;
                store.Commit()?;
            }
            shell.cast::<IPersistFile>()?.Save(&HSTRING::from(path.as_os_str()), true)
        }
    };
    let _ = std::fs::create_dir_all(folder);
    make().map_err(|_| "Windows did not take the shortcut.".to_string())?;
    Ok(path)
}

/// Only takes away shortcuts that still lead to us.
pub fn unlink(paths: &[PathBuf]) { for path in paths { if ours(path) { let _ = std::fs::remove_file(path); } } }

/// What Windows starts under this name when somebody signs in. Empty when it is switched off in Windows' own settings.
pub fn startup(entry: &str) -> Option<String> {
    let places = places::get();
    let mut text = [0u16; 2048];
    let mut size = size_of_val(&text) as u32;
    let mut off = [0u8; 64];
    let mut length = off.len() as u32;
    unsafe {
        if RegGetValueW(HKEY_CURRENT_USER, &HSTRING::from(&places.run), &HSTRING::from(entry), RRF_RT_REG_SZ, None, Some(text.as_mut_ptr().cast()), Some(&mut size)) != ERROR_SUCCESS { return None; }
        // An odd first number there means off.
        let known = RegGetValueW(HKEY_CURRENT_USER, &HSTRING::from(&places.run_off), &HSTRING::from(entry), RRF_RT_REG_BINARY, None, Some(off.as_mut_ptr().cast()), Some(&mut length)) == ERROR_SUCCESS;
        if known && off[0] & 1 == 1 { return None; }
    }
    let length = text.iter().position(|letter| *letter == 0)?;
    Some(String::from_utf16_lossy(&text[..length]))
}

/// Starts a program with Windows from now on, or no longer.
pub fn set_startup(entry: &str, command: Option<&str>) -> Result<(), String> {
    let places = places::get();
    let (run, off, entry) = (HSTRING::from(&places.run), HSTRING::from(&places.run_off), HSTRING::from(entry));
    unsafe {
        let result = match command {
            Some(command) => {
                let bytes: Vec<u8> = command.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
                RegSetKeyValueW(HKEY_CURRENT_USER, &run, &entry, REG_SZ.0, Some(bytes.as_ptr().cast()), bytes.len() as u32)
            }
            None => RegDeleteKeyValueW(HKEY_CURRENT_USER, &run, &entry),
        };
        // Else a switch that was turned off in Windows earlier would still count.
        let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, &off, &entry);
        if matches!(result, ERROR_SUCCESS | ERROR_FILE_NOT_FOUND) { Ok(()) } else { Err("Windows did not take the change.".into()) }
    }
}

/// Takes away that Windows opens `frostymovies:` links with this program. The companion writes that itself, see its scheme.rs.
pub fn forget_links_to(program: &Path) {
    let key = "Software\\Classes\\frostymovies";
    let mut text = [0u16; 2048];
    let mut size = size_of_val(&text) as u32;
    unsafe {
        if RegGetValueW(HKEY_CURRENT_USER, &HSTRING::from(format!("{key}\\shell\\open\\command")), PCWSTR::null(), RRF_RT_REG_SZ, None, Some(text.as_mut_ptr().cast()), Some(&mut size)) != ERROR_SUCCESS { return; }
        let length = text.iter().position(|letter| *letter == 0).unwrap_or(0);
        if String::from_utf16_lossy(&text[..length]).to_lowercase().starts_with(&format!("\"{}\"", program.display()).to_lowercase()) { let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(key)); }
    }
}

/// A program that was started by way of Windows.
pub struct Begun(HANDLE);
impl Begun { pub fn ended(&self) -> bool { self.0.is_invalid() || unsafe { WaitForSingleObject(self.0, 0) } != WAIT_TIMEOUT } }
impl Drop for Begun { fn drop(&mut self) { if !self.0.is_invalid() { unsafe { let _ = CloseHandle(self.0); } } } }

/// Starts a setup like a double click does. Windows asks for permission when it needs that, and "No" there is an error here.
pub fn run(path: &Path) -> Result<Begun, String> {
    com();
    let file = HSTRING::from(path.as_os_str());
    let mut about = SHELLEXECUTEINFOW { cbSize: size_of::<SHELLEXECUTEINFOW>() as u32, fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC, lpFile: PCWSTR(file.as_ptr()), nShow: SW_SHOWNORMAL.0, ..Default::default() };
    unsafe { ShellExecuteExW(&mut about) }.map_err(|error| error.to_string())?;
    Ok(Begun(about.hProcess))
}

fn key() -> HSTRING { HSTRING::from(format!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{}", places::get().key)) }

/// Lets Windows show Frostysuite under its installed apps.
pub fn register(version: &str, size: u64) -> Result<(), String> {
    let exe = places::get().exe().display().to_string();
    let words = [
        ("DisplayName", "Frostysuite".to_string()), ("DisplayVersion", version.into()), ("Publisher", "Frostysuite".into()), ("DisplayIcon", format!("{exe},0")),
        ("InstallLocation", places::get().root.display().to_string()), ("ModifyPath", format!("\"{exe}\"")),
        ("UninstallString", format!("\"{exe}\" --uninstall")), ("QuietUninstallString", format!("\"{exe}\" --uninstall --quiet")),
        ("URLInfoAbout", "https://github.com/abcfrosty/frostysuite".into()),
    ];
    unsafe {
        let mut handle = HKEY::default();
        let mut result = RegCreateKeyExW(HKEY_CURRENT_USER, &key(), None, PCWSTR::null(), REG_OPTION_NON_VOLATILE, KEY_WRITE, None, &mut handle, None);
        if result != ERROR_SUCCESS { return Err("Windows did not take the entry in its list of apps.".into()); }
        for (name, text) in words {
            let bytes: Vec<u8> = text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
            let answer = RegSetValueExW(handle, &HSTRING::from(name), None, REG_SZ, Some(&bytes));
            if answer != ERROR_SUCCESS { result = answer; }
        }
        for (name, number) in [("EstimatedSize", (size / 1024) as u32), ("NoRepair", 1)] { let _ = RegSetValueExW(handle, &HSTRING::from(name), None, REG_DWORD, Some(&number.to_le_bytes())); }
        let _ = RegCloseKey(handle);
        if result == ERROR_SUCCESS { Ok(()) } else { Err("Windows did not take the entry in its list of apps.".into()) }
    }
}

/// Where Frostysuite is installed, as Windows' list of apps has it.
pub fn registered(key: &str) -> Option<PathBuf> {
    let mut text = [0u16; 1024];
    let mut size = size_of_val(&text) as u32;
    let path = HSTRING::from(format!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{key}"));
    unsafe { if RegGetValueW(HKEY_CURRENT_USER, &path, w!("InstallLocation"), RRF_RT_REG_SZ, None, Some(text.as_mut_ptr().cast()), Some(&mut size)) != ERROR_SUCCESS { return None; } }
    let length = text.iter().position(|letter| *letter == 0)?;
    Some(String::from_utf16_lossy(&text[..length]).into())
}

pub fn unregister() -> bool { unsafe { matches!(RegDeleteTreeW(HKEY_CURRENT_USER, &key()), ERROR_SUCCESS | ERROR_FILE_NOT_FOUND) } }

/// The version a program carries in its file.
pub fn version_of(path: &Path) -> Option<String> {
    let name = HSTRING::from(path.as_os_str());
    unsafe {
        let size = GetFileVersionInfoSizeW(&name, None);
        if size == 0 { return None; }
        let mut data = vec![0u8; size as usize];
        GetFileVersionInfoW(&name, None, size, data.as_mut_ptr().cast()).ok()?;
        let (mut place, mut length) = (std::ptr::null_mut(), 0);
        if !VerQueryValueW(data.as_ptr().cast(), w!("\\"), &mut place, &mut length).as_bool() || (length as usize) < size_of::<VS_FIXEDFILEINFO>() { return None; }
        let about = place.cast::<VS_FIXEDFILEINFO>().read_unaligned();
        let (high, low) = (about.dwFileVersionMS, about.dwFileVersionLS);
        Some(format!("{}.{}.{}", high >> 16, high & 0xffff, low >> 16)).filter(|text| text != "0.0.0")
    }
}

/// Only for addresses that are written in this program.
pub fn page(address: &'static str) {
    // A test only writes down what it would open.
    if let Some(base) = places::test("BASE") { let _ = std::fs::write(PathBuf::from(base).join("page.txt"), address); return; }
    com(); unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(address), None, None, SW_SHOWNORMAL); } }

/// Lets the person pick a folder. `None` when they changed their mind.
pub fn pick_folder(above: Option<isize>) -> Option<PathBuf> {
    if let Some(picked) = places::test("PICK") { return Some(picked.into()); }
    com();
    unsafe {
        let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
        dialog.SetOptions(dialog.GetOptions().ok()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR).ok()?;
        let _ = dialog.SetTitle(w!("Where should Frostysuite go?"));
        let _ = dialog.SetOkButtonLabel(w!("Use this folder"));
        dialog.Show(above.map(|window| HWND(window as *mut _))).ok()?;
        let name = dialog.GetResult().ok()?.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
        let path = name.to_string().ok();
        CoTaskMemFree(Some(name.0 as *const _));
        path.map(Into::into)
    }
}

pub fn say(text: &str) { unsafe { MessageBoxW(None, &HSTRING::from(text), w!("Frostysuite"), MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND); } }
pub fn ask(text: &str) -> bool { unsafe { MessageBoxW(None, &HSTRING::from(text), w!("Frostysuite"), MB_YESNO | MB_ICONINFORMATION | MB_SETFOREGROUND) == IDYES } }

pub fn room(folder: &Path) -> Option<u64> {
    let mut free = 0;
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(folder.as_os_str()), Some(&mut free), None, None).ok()?; }
    Some(free)
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_the_version_of_a_program() {
        let system = std::env::var("SystemRoot").unwrap();
        assert!(super::version_of(format!("{system}\\System32\\notepad.exe").as_ref()).is_some_and(|text| text.split('.').count() == 3));
        assert_eq!(super::version_of(format!("{system}\\win.ini").as_ref()), None);
    }
}
