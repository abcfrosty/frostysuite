//! Black see-through sheets over whole screens. Plain windows on one thread, so they cost next to nothing,
//! and Windows takes them away by itself if this program ever dies.
use super::screens::{self, Screen};
use std::{cell::RefCell, collections::HashMap, sync::{mpsc, Mutex, OnceLock}};
use windows::core::w;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Gdi::{GetStockObject, BLACK_BRUSH, HBRUSH};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT};
use windows::Win32::UI::WindowsAndMessaging::*;

pub enum Order {
    /// Darkness of one screen, 0 to 100. 0 takes the sheet away.
    Set(String, u32),
    /// Ctrl+Alt+N only belongs to us while night mode is on.
    Key(bool),
}

struct Thread { orders: Mutex<mpsc::Sender<Order>>, window: isize }
static THREAD: OnceLock<Thread> = OnceLock::new();
thread_local! { static SHEETS: RefCell<HashMap<String, (HWND, u32)>> = RefCell::default(); }

const WAKE: u32 = WM_APP + 1;
const KEY: i32 = 1;

pub fn send(order: Order) {
    if screens::pretend() { return; }
    let thread = THREAD.get_or_init(|| {
        let (orders, inbox) = mpsc::channel();
        let (ready, window) = mpsc::channel();
        std::thread::spawn(move || run(inbox, ready));
        Thread { orders: Mutex::new(orders), window: window.recv().unwrap_or(0) }
    });
    if let Ok(orders) = thread.orders.lock() { let _ = orders.send(order); }
    unsafe { let _ = PostMessageW(Some(HWND(thread.window as *mut _)), WAKE, WPARAM(0), LPARAM(0)); }
}

fn run(inbox: mpsc::Receiver<Order>, ready: mpsc::Sender<isize>) {
    unsafe {
        let module: HINSTANCE = GetModuleHandleW(None).map(Into::into).unwrap_or_default();
        let class = WNDCLASSW { lpfnWndProc: Some(answer), hInstance: module, lpszClassName: w!("FrostySheet"),
            hbrBackground: HBRUSH(GetStockObject(BLACK_BRUSH).0), ..Default::default() };
        RegisterClassW(&class);
        // Never shown. A real window, so that Windows tells it about shutting down and about changed screens.
        let Ok(main) = CreateWindowExW(WS_EX_TOOLWINDOW, w!("FrostySheet"), w!("Frosty night mode"), WS_POPUP, 0, 0, 0, 0, None, None, Some(module), None) else { return };
        let _ = ready.send(main.0 as isize);
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
            if message.message == WAKE {
                while let Ok(order) = inbox.try_recv() {
                    match order {
                        Order::Set(output, level) => set(&output, level, module),
                        Order::Key(true) => { let _ = RegisterHotKey(Some(main), KEY, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, u32::from(b'N')); }
                        Order::Key(false) => { let _ = UnregisterHotKey(Some(main), KEY); }
                    }
                }
            }
            DispatchMessageW(&message);
        }
    }
}

unsafe extern "system" fn answer(window: HWND, message: u32, first: WPARAM, second: LPARAM) -> LRESULT {
    match message {
        WM_HOTKEY => { std::thread::spawn(|| super::stop()); LRESULT(0) }
        // Windows waits for this answer, so the brightness is back before the PC turns off.
        WM_ENDSESSION if first.0 != 0 => { super::stop(); LRESULT(0) }
        WM_DISPLAYCHANGE => { place_all(); std::thread::spawn(super::give_back_later); LRESULT(0) }
        WM_MOUSEACTIVATE => LRESULT(MA_NOACTIVATE as isize),
        _ => DefWindowProcW(window, message, first, second),
    }
}

unsafe fn place(window: HWND, screen: &Screen) {
    let _ = SetWindowPos(window, Some(HWND_TOPMOST), screen.x, screen.y, screen.width, screen.height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
}

unsafe fn place_all() {
    let screens = screens::list();
    SHEETS.with_borrow_mut(|sheets| sheets.retain(|output, (window, _)| match screens.iter().find(|screen| screen.output == *output) {
        Some(screen) => { place(*window, screen); true }
        None => { let _ = DestroyWindow(*window); false }
    }));
}

unsafe fn set(output: &str, level: u32, module: HINSTANCE) {
    let known = SHEETS.with_borrow(|sheets| sheets.get(output).copied());
    if level == 0 {
        if let Some((window, _)) = known { let _ = DestroyWindow(window); }
        SHEETS.with_borrow_mut(|sheets| sheets.remove(output));
        return;
    }
    let window = match known {
        Some((_, now)) if now == level => return,
        Some((window, _)) => window,
        None => {
            let Some(screen) = screens::list().into_iter().find(|screen| screen.output == output) else { return };
            // Lets every click through, never takes the focus, stays out of the taskbar and Alt+Tab.
            let style = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST;
            let Ok(window) = CreateWindowExW(style, w!("FrostySheet"), w!("Dimmed screen"), WS_POPUP, screen.x, screen.y, screen.width, screen.height, None, None, Some(module), None) else { return };
            let _ = SetLayeredWindowAttributes(window, COLORREF(0), 0, LWA_ALPHA);
            place(window, &screen);
            window
        }
    };
    let _ = SetLayeredWindowAttributes(window, COLORREF(0), (level.min(100) * 255 / 100) as u8, LWA_ALPHA);
    SHEETS.with_borrow_mut(|sheets| sheets.insert(output.into(), (window, level)));
}
