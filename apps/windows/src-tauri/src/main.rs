// Windows shell for the to-do web app: the main window shows the server's app, a global shortcut opens a
// small always-on-top quick entry window, and closing the main window keeps the app in the tray.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod active_url;
mod outlook;
mod outlook_com;
mod update;

use std::path::PathBuf;
use std::str::FromStr;
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const DEFAULT_SHORTCUT: &str = "Ctrl+Alt+T";

/// Saved in the app config folder as config.json. Edit `shortcut` there to change the hotkey.
#[derive(Serialize, Deserialize, Clone, Default)]
struct Config {
    server: Option<String>,
    shortcut: Option<String>,
}

struct State(Mutex<Config>);

fn config_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("config.json"))
}
fn load_config(app: &AppHandle) -> Config {
    config_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}
fn save_config(app: &AppHandle, c: &Config) -> Result<(), String> {
    let p = config_path(app).ok_or("설정 폴더를 찾지 못했습니다")?;
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(p, serde_json::to_string_pretty(c).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}
pub(crate) fn server(app: &AppHandle) -> Option<String> {
    app.state::<State>().0.lock().ok()?.server.clone()
}

/// The main window on the server's Today list, or the local setup page when no server is saved yet.
fn show_main(app: &AppHandle) {
    open_main(app, true);
}

/// The main window on the server's settings page, where the version and the update button are.
fn show_settings(app: &AppHandle) {
    show_main(app);
    let (Some(w), Some(url)) = (app.get_webview_window("main"), server(app).and_then(|s| Url::parse(&format!("{s}/settings")).ok())) else {
        return;
    };
    let _ = w.navigate(url);
}

/// Creates the main window if needed. Hidden, it still runs the web app, which keeps Outlook's busy time up to date.
fn open_main(app: &AppHandle, visible: bool) {
    if let Some(w) = app.get_webview_window("main") {
        if visible {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
        return;
    }
    let url = match server(app).and_then(|s| Url::parse(&format!("{s}/today")).ok()) {
        Some(u) => WebviewUrl::External(u),
        None => WebviewUrl::App("index.html".into()),
    };
    let _ = WebviewWindowBuilder::new(app, "main", url)
        .title("띵즈")
        .inner_size(1180.0, 800.0)
        .min_inner_size(420.0, 520.0)
        .visible(visible)
        .on_navigation({
            let app = app.clone();
            move |url: &Url| mail_navigation(&app, url)
        })
        // The page marks a saved item by its title: this needs no IPC permission, so it works even when the
        // close_quick call is refused.
        .on_document_title_changed(|window, title| {
            if title == shell_core::QUICK_DONE_TITLE {
                let _ = window.hide();
            }
        })
        .build();
}

/// Navigation guard for the app's windows: an `outlook-mail:` link opens that mail in desktop Outlook (on another
/// thread, since COM can be slow) and the navigation is cancelled; a failure shows a Windows notification.
/// Anything else navigates as usual.
fn mail_navigation(app: &AppHandle, url: &Url) -> bool {
    let Some(id) = shell_core::parse_mail_link(url.as_str()) else {
        return true;
    };
    let (id, app) = (id.to_string(), app.clone());
    std::thread::spawn(move || {
        if let Err(e) = outlook_com::open_mail(&id) {
            eprintln!("could not open the Outlook mail: {e}");
            let _ = app
                .notification()
                .builder()
                .title("띵즈")
                .body("메일을 열지 못했습니다. Outlook에서 메일이 옮겨졌거나 지워졌을 수 있습니다.")
                .show();
        }
    });
    false
}

/// Opens quick entry for whatever page is in front (Chrome/Edge address, Outlook's selected mail and window title,
/// best effort).
fn show_quick(app: &AppHandle) {
    let Some(server) = server(app) else {
        show_main(app);
        return;
    };
    let page = active_url::active_page(Duration::from_millis(400));
    let Ok(url) = Url::parse(&shell_core::quick_entry_url(&server, page.url.as_deref(), page.title.as_deref(), page.link_title.as_deref())) else {
        return;
    };
    if let Some(w) = app.get_webview_window("quick") {
        let _ = w.navigate(url);
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let _ = WebviewWindowBuilder::new(app, "quick", WebviewUrl::External(url))
        .title("빠른 입력")
        .inner_size(560.0, 220.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .focused(true)
        .on_navigation({
            let app = app.clone();
            move |url: &Url| mail_navigation(&app, url)
        })
        // The page marks a saved item by its title: this needs no IPC permission, so it works even when the
        // close_quick call is refused.
        .on_document_title_changed(|window, title| {
            if title == shell_core::QUICK_DONE_TITLE {
                let _ = window.hide();
            }
        })
        .build();
}

/// First run: the local setup page saves the server address, then the main window loads it.
#[tauri::command]
fn set_server(app: AppHandle, url: String) -> Result<String, String> {
    let s = shell_core::normalize_server(&url).map_err(str::to_string)?;
    let cfg = {
        let st = app.state::<State>();
        let mut c = st.0.lock().map_err(|e| e.to_string())?;
        c.server = Some(s.clone());
        c.clone()
    };
    save_config(&app, &cfg)?;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.navigate(Url::parse(&format!("{s}/today")).map_err(|e| e.to_string())?);
    }
    Ok(s)
}

/// Shows a Windows notification for a due reminder. Only the saved server's own pages may call it. `url` is the
/// app path of the to-do; clicking the notification only brings the app forward for now, so it is unused.
#[tauri::command]
fn notify(app: AppHandle, webview: tauri::Webview, title: String, body: String, url: String) -> Result<(), String> {
    let _ = url;
    outlook::check_page(&app, &webview)?;
    app.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
}

/// Hides the quick entry window once its item is saved. WebView2 ignores `window.close()` in a window the page did
/// not open, which left an empty white window on screen.
#[tauri::command]
fn close_quick(webview: tauri::Webview) {
    if webview.label() == "quick" {
        let _ = webview.window().hide();
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "열기", true, None::<&str>)?;
    let quick = MenuItem::with_id(app, "quick", "빠른 입력", true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", "로그인 시 실행", true, app.autolaunch().is_enabled().unwrap_or(false), None::<&str>)?;
    let update = MenuItem::with_id(app, "update", "업데이트 확인", true, None::<&str>)?;
    let reset = MenuItem::with_id(app, "reset", "서버 주소 바꾸기", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &quick, &sep, &autostart, &update, &reset, &sep, &quit])?;
    let toggle = autostart.clone();
    TrayIconBuilder::with_id("tray")
        .icon(app.default_window_icon().cloned().expect("bundled icon"))
        .tooltip("띵즈")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, e| match e.id().as_ref() {
            "open" => show_main(app),
            "quick" => show_quick(app),
            "autostart" => {
                let al = app.autolaunch();
                let on = al.is_enabled().unwrap_or(false);
                let _ = if on { al.disable() } else { al.enable() };
                let _ = toggle.set_checked(al.is_enabled().unwrap_or(!on));
            }
            "update" => show_settings(app),
            "reset" => {
                if let Ok(mut c) = app.state::<State>().0.lock() {
                    c.server = None;
                    let _ = save_config(app, &c);
                }
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.destroy();
                }
                show_main(app);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        show_quick(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![set_server, outlook::outlook_busy_sync, outlook::outlook_read_events, notify, close_quick, update::shell_version, update::update_check, update::update_install])
        .setup(|app| {
            let handle = app.handle().clone();
            let cfg = load_config(&handle);
            let combo = cfg.shortcut.clone().unwrap_or_else(|| DEFAULT_SHORTCUT.into());
            app.manage(State(Mutex::new(cfg)));
            let shortcut = Shortcut::from_str(&combo).or_else(|_| Shortcut::from_str(DEFAULT_SHORTCUT))?;
            if let Err(e) = handle.global_shortcut().register(shortcut) {
                eprintln!("global shortcut {combo} unavailable: {e}");
            }
            build_tray(&handle)?;
            // Started at login with --hidden: stay in the tray until asked, but load the app in a hidden window so
            // Outlook's busy time keeps up (only once a server is saved; the setup page has nothing to run).
            let updated = update::just_updated(&handle);
            if updated || !std::env::args().any(|a| a == "--hidden") {
                show_main(&handle);
            } else if server(&handle).is_some() {
                open_main(&handle, false);
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // Closing hides to the tray; quick entry also hides when it loses focus.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
            }
            WindowEvent::Focused(false) if window.label() == "quick" => {
                let _ = window.hide();
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("failed to start");
}
