//! The screens of this PC and their brightness, taken from the brightness app. Talks to the monitor itself (DDC).
use std::{collections::HashMap, mem::size_of};
use windows::core::BOOL;
use windows::Win32::Devices::Display::*;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Gdi::*;

#[derive(Clone, Debug, PartialEq)]
pub struct Screen {
    /// The monitor itself. Stays the same after a restart, unlike Windows' display numbers.
    pub id: String,
    /// Windows' name for the output, like \\.\DISPLAY1.
    pub output: String,
    pub label: String,
    pub primary: bool,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

fn narrow(text: &[u16]) -> String { String::from_utf16_lossy(&text[..text.iter().position(|&c| c == 0).unwrap_or(text.len())]) }

/// Debug builds can pretend, so tests never change a real screen.
pub fn pretend() -> bool { cfg!(debug_assertions) && std::env::var_os("FROSTY_FAKE_SCREENS").is_some() }

/// Output name to (friendly name, monitor path).
fn names() -> HashMap<String, (String, String)> {
    let mut paths = vec![];
    // The layout can change between asking for the size and reading.
    for _ in 0..3 { unsafe {
        let (mut path_count, mut mode_count) = (0u32, 0u32);
        if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count) != ERROR_SUCCESS { continue; }
        paths = vec![DISPLAYCONFIG_PATH_INFO::default(); path_count as usize];
        let mut modes = vec![DISPLAYCONFIG_MODE_INFO::default(); mode_count as usize];
        if QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut path_count, paths.as_mut_ptr(), &mut mode_count, modes.as_mut_ptr(), None) == ERROR_SUCCESS {
            paths.truncate(path_count as usize);
            break;
        }
        paths.clear();
    } }
    paths.iter().filter_map(|path| unsafe {
        let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
        source.header = DISPLAYCONFIG_DEVICE_INFO_HEADER { r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
            size: size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32, adapterId: path.sourceInfo.adapterId, id: path.sourceInfo.id };
        let mut target = DISPLAYCONFIG_TARGET_DEVICE_NAME::default();
        target.header = DISPLAYCONFIG_DEVICE_INFO_HEADER { r#type: DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
            size: size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32, adapterId: path.targetInfo.adapterId, id: path.targetInfo.id };
        (DisplayConfigGetDeviceInfo(&mut source.header) == 0 && DisplayConfigGetDeviceInfo(&mut target.header) == 0)
            .then(|| (narrow(&source.viewGdiDeviceName), (narrow(&target.monitorFriendlyDeviceName), narrow(&target.monitorDevicePath))))
    }).collect()
}

unsafe extern "system" fn collect(monitor: HMONITOR, _: HDC, _: *mut RECT, list: LPARAM) -> BOOL {
    (*(list.0 as *mut Vec<HMONITOR>)).push(monitor);
    TRUE
}

fn info(monitor: HMONITOR) -> Option<MONITORINFOEXW> {
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
    unsafe { GetMonitorInfoW(monitor, &mut info as *mut _ as *mut MONITORINFO) }.as_bool().then_some(info)
}

fn monitors() -> Vec<(HMONITOR, MONITORINFOEXW)> {
    let mut list: Vec<HMONITOR> = vec![];
    unsafe { let _ = EnumDisplayMonitors(None, None, Some(collect), LPARAM(&mut list as *mut _ as isize)); }
    list.into_iter().filter_map(|monitor| Some((monitor, info(monitor)?))).collect()
}

/// All screens from left to right, the way they stand on the desk.
pub fn list() -> Vec<Screen> {
    if pretend() {
        let away = pretended(|all| all.map(|(_, how)| how == '!'));
        return (0..3).filter(|&n| !away[n as usize]).map(|n| Screen { id: format!("pretend-{n}"), output: format!("P{n}"), label: ["Left", "Middle", "Right"][n as usize].into(),
            primary: n == 1, x: n * 1920, y: 0, width: 1920, height: 1080 }).collect();
    }
    let names = names();
    let mut out: Vec<Screen> = monitors().iter().map(|(_, info)| {
        let output = narrow(&info.szDevice);
        let (friendly, path) = names.get(&output).cloned().unwrap_or_default();
        let number = output.trim_start_matches(|c: char| !c.is_ascii_digit());
        let rect = info.monitorInfo.rcMonitor;
        Screen {
            id: if path.is_empty() { output.clone() } else { path },
            label: if friendly.is_empty() || friendly.starts_with("Generic") { format!("Screen {number}") } else { friendly },
            primary: info.monitorInfo.dwFlags & 1 != 0,
            x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top,
            output,
        }
    }).collect();
    out.sort_by_key(|screen| (screen.x, screen.y));
    out
}

/// The output that holds the window the person is using right now.
pub fn in_use() -> Option<String> {
    if pretend() { return Some("P1".into()); }
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let monitor = unsafe { MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTOPRIMARY) };
    info(monitor).map(|info| narrow(&info.szDevice))
}

/// Light and manner of each made-up screen: ' ' is fine, '?' does not answer, '!' is unplugged. When FROSTY_FAKE_SCREENS
/// names a file they are kept there, as real monitors keep their light when this program ends.
type Pretended = [(u32, char); 3];
static PRETEND: std::sync::Mutex<Pretended> = std::sync::Mutex::new([(80, ' '), (70, ' '), (60, ' ')]);

pub fn pretended<R>(job: impl FnOnce(&mut Pretended) -> R) -> R {
    let mut all = PRETEND.lock().unwrap_or_else(|broken| broken.into_inner());
    let file = std::env::var("FROSTY_FAKE_SCREENS").ok().filter(|name| name != "1");
    if let Some(text) = file.as_ref().and_then(|file| std::fs::read_to_string(file).ok()) {
        for (screen, word) in all.iter_mut().zip(text.split_whitespace()) {
            *screen = (word.trim_start_matches(['?', '!']).parse().unwrap_or(0), word.chars().next().filter(|sign| "?!".contains(*sign)).unwrap_or(' '));
        }
    }
    let was = *all;
    let answer = job(&mut all);
    if let Some(file) = file.filter(|_| was != *all) { let _ = std::fs::write(file, all.map(|(light, how)| format!("{how}{light}").trim().to_owned()).join(" ")); }
    answer
}

fn pretended_number(output: &str) -> Option<usize> { output.strip_prefix('P')?.parse().ok().filter(|&number| number < 3) }

/// Runs `job` with the monitor behind this output.
fn with_monitor<R>(output: &str, job: impl FnOnce(HANDLE) -> Option<R>) -> Option<R> {
    let monitor = monitors().into_iter().find(|(_, info)| narrow(&info.szDevice) == output)?.0;
    unsafe {
        let mut count = 0u32;
        GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, &mut count).ok()?;
        let mut list = vec![PHYSICAL_MONITOR::default(); count as usize];
        GetPhysicalMonitorsFromHMONITOR(monitor, &mut list).ok()?;
        let result = list.first().and_then(|first| job(first.hPhysicalMonitor));
        let _ = DestroyPhysicalMonitors(&list);
        result
    }
}

/// Monitors miss a request now and then, so each one is tried three times.
fn patiently<R>(mut job: impl FnMut() -> Option<R>) -> Option<R> {
    (0..3).find_map(|n| {
        if n > 0 { std::thread::sleep(std::time::Duration::from_millis(60)); }
        job()
    })
}

fn range(handle: HANDLE) -> Option<(u32, u32, u32)> {
    let (mut low, mut now, mut high) = (0u32, 0u32, 0u32);
    (unsafe { GetMonitorBrightness(handle, &mut low, &mut now, &mut high) } != 0 && high > low).then_some((low, now, high))
}

/// The monitor's own light in percent. None when it can't be changed from the PC.
pub fn light(output: &str) -> Option<u32> {
    if pretend() { let number = pretended_number(output)?; return pretended(|all| (all[number].1 == ' ').then_some(all[number].0)); }
    patiently(|| with_monitor(output, |handle| range(handle).map(|(low, now, high)| (now.saturating_sub(low) * 100 + (high - low) / 2) / (high - low))))
}

pub fn set_light(output: &str, percent: u32) -> bool {
    if pretend() {
        let Some(number) = pretended_number(output) else { return false };
        return pretended(|all| { let answers = all[number].1 == ' '; if answers { all[number].0 = percent; } answers });
    }
    patiently(|| with_monitor(output, |handle| {
        let (low, _, high) = range(handle)?;
        (unsafe { SetMonitorBrightness(handle, low + ((high - low) * percent.min(100) + 50) / 100) } != 0).then_some(())
    })).is_some()
}

