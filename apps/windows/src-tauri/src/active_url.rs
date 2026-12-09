//! The page the user is looking at when they press the shortcut: the foreground window's title, for Chrome or
//! Edge the address bar value read through UI Automation, and for desktop (classic) Outlook the selected mail.
//! Best effort: any failure yields None, and the slow reads run on a helper thread with a time limit.

use std::sync::mpsc;
use std::time::Duration;

/// Window class of Chrome, Edge and other Chromium browsers.
const CHROME_CLASS: &str = "Chrome_WidgetWin_1";
/// Window class of desktop (classic) Outlook's main and item windows.
const OUTLOOK_CLASS: &str = "rctrl_renwnd32";
/// Outlook's object model can be slow to answer; only it gets this longer limit.
const OUTLOOK_TIMEOUT: Duration = Duration::from_millis(1500);

/// What was in front when the shortcut fired.
#[derive(Debug, Default, Clone)]
pub struct ActivePage {
    pub url: Option<String>,
    pub title: Option<String>,
    pub link_title: Option<String>,
}

/// The foreground window: its handle (as an integer, so it can cross threads), raw title and class.
struct Foreground {
    hwnd: isize,
    title: String,
    class: String,
}

/// Runs `f` on a helper thread, giving up after `timeout`.
fn within<T: Send + 'static>(timeout: Duration, f: impl FnOnce() -> Option<T> + Send + 'static) -> Option<T> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(f());
    });
    rx.recv_timeout(timeout).ok().flatten()
}

/// Reads the foreground window. A browser's address gets `timeout` (Chrome's UIA tree can be slow); Outlook's
/// selected mail gets `OUTLOOK_TIMEOUT`. On any failure only the window title is kept.
pub fn active_page(timeout: Duration) -> ActivePage {
    let Some(fg) = foreground() else {
        return ActivePage::default();
    };
    let title = Some(shell_core::clean_title(&fg.title)).filter(|t| !t.is_empty());
    match fg.class.as_str() {
        OUTLOOK_CLASS => {
            let mail = within(OUTLOOK_TIMEOUT, crate::outlook_com::selected_mail)
                .and_then(|(id, subject)| Some((shell_core::mail_link(&id)?, subject)));
            match mail {
                Some((link, subject)) => {
                    let title = Some(subject.trim().to_string()).filter(|s| !s.is_empty()).or(title);
                    let link_title = title.as_ref().map(|t| format!("메일: {t}"));
                    ActivePage { url: Some(link), title, link_title }
                }
                None => ActivePage { title, ..Default::default() },
            }
        }
        CHROME_CLASS => {
            let hwnd = fg.hwnd;
            ActivePage { url: within(timeout, move || browser_url(hwnd)), title, link_title: None }
        }
        _ => ActivePage { title, ..Default::default() },
    }
}

#[cfg(not(windows))]
fn foreground() -> Option<Foreground> {
    None
}

#[cfg(not(windows))]
fn browser_url(_hwnd: isize) -> Option<String> {
    None
}

#[cfg(windows)]
fn foreground() -> Option<Foreground> {
    use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetWindowTextW};

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }
        let mut buf = [0u16; 512];
        let n = GetWindowTextW(hwnd, &mut buf).max(0) as usize;
        let title = String::from_utf16_lossy(&buf[..n]);
        let mut cls = [0u16; 256];
        let n = GetClassNameW(hwnd, &mut cls).max(0) as usize;
        let class = String::from_utf16_lossy(&cls[..n]);
        Some(Foreground { hwnd: hwnd.0 as isize, title, class })
    }
}

/// The address bar value of a Chromium browser window, through UI Automation.
#[cfg(windows)]
fn browser_url(hwnd: isize) -> Option<String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Accessibility::{
        CUIAutomation, IUIAutomation, IUIAutomationValuePattern, TreeScope_Descendants, UIA_ControlTypePropertyId,
        UIA_EditControlTypeId, UIA_ValuePatternId,
    };

    unsafe {
        let hwnd = HWND(hwnd as *mut core::ffi::c_void);
        let inited = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
        let url = (|| -> Option<String> {
            let uia: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
            let root = uia.ElementFromHandle(hwnd).ok()?;
            let cond = uia.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_EditControlTypeId.0)).ok()?;
            // The first edit control in a Chromium window is the address bar.
            let edit = root.FindFirst(TreeScope_Descendants, &cond).ok()?;
            let pattern: IUIAutomationValuePattern = edit.GetCurrentPatternAs(UIA_ValuePatternId).ok()?;
            shell_core::address_bar_url(&pattern.CurrentValue().ok()?.to_string())
        })();
        if inited {
            CoUninitialize();
        }
        url
    }
}
