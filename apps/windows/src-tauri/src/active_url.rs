//! The page the user is looking at when they press the shortcut: the foreground window's title, and for
//! Chrome or Edge the address bar value read through UI Automation. Best effort: any failure yields None.

use std::sync::mpsc;
use std::time::Duration;

/// What was in front when the shortcut fired.
#[derive(Debug, Default, Clone)]
pub struct ActivePage {
    pub url: Option<String>,
    pub title: Option<String>,
}

/// Reads the foreground window on a helper thread, giving up after `timeout` (Chrome's UIA tree can be slow).
pub fn active_page(timeout: Duration) -> ActivePage {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(read());
    });
    rx.recv_timeout(timeout).unwrap_or_default()
}

#[cfg(not(windows))]
fn read() -> ActivePage {
    ActivePage::default()
}

#[cfg(windows)]
fn read() -> ActivePage {
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Accessibility::{
        CUIAutomation, IUIAutomation, IUIAutomationValuePattern, TreeScope_Descendants, UIA_ControlTypePropertyId,
        UIA_EditControlTypeId, UIA_ValuePatternId,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetWindowTextW};

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return ActivePage::default();
        }
        let mut buf = [0u16; 512];
        let n = GetWindowTextW(hwnd, &mut buf).max(0) as usize;
        let raw_title = String::from_utf16_lossy(&buf[..n]);
        let mut cls = [0u16; 256];
        let n = GetClassNameW(hwnd, &mut cls).max(0) as usize;
        let class = String::from_utf16_lossy(&cls[..n]);
        let title = Some(shell_core::clean_title(&raw_title)).filter(|t| !t.is_empty());
        // Chrome, Edge and other Chromium browsers share this window class.
        if class != "Chrome_WidgetWin_1" {
            return ActivePage { url: None, title };
        }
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
        ActivePage { url, title }
    }
}
