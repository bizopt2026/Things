//! Writes busy placeholders into desktop (classic) Outlook on this PC, for servers that cannot write through
//! Graph (ICS or read-only connections). The web app sends what Outlook should hold; the placeholders written
//! so far are kept in the app config folder (outlook_busy.json). Outlook is driven directly through its COM
//! object model (see outlook_com.rs), so no Microsoft sign-in, consent or helper process is involved.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use shell_core::outlook_busy::{self, DesktopEvent, Placeholders, Report, Wanted};
use tauri::{AppHandle, Manager, Webview};

/// One run at a time: the map file and Outlook are shared.
static RUNNING: Mutex<()> = Mutex::new(());

fn map_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("outlook_busy.json"))
}
fn load(app: &AppHandle) -> Placeholders {
    map_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}
fn save(app: &AppHandle, rows: &Placeholders) -> Result<(), String> {
    let p = map_path(app).ok_or("설정 폴더를 찾지 못했습니다")?;
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(p, serde_json::to_string_pretty(rows).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// Only the saved server's own pages may write to Outlook.
fn same_origin(a: &tauri::Url, b: &str) -> bool {
    tauri::Url::parse(b).map(|b| a.origin() == b.origin()).unwrap_or(false)
}

pub(crate) fn check_page(app: &AppHandle, webview: &Webview) -> Result<(), String> {
    let server = crate::server(app).ok_or("서버가 연결되어 있지 않습니다")?;
    let url = webview.url().map_err(|e| e.to_string())?;
    if same_origin(&url, &server) { Ok(()) } else { Err("이 페이지는 Outlook을 쓸 수 없습니다".into()) }
}

/// Company events in desktop Outlook from `from` up to `to_exclusive` (local dates), without this app's placeholders.
#[tauri::command]
pub async fn outlook_read_events(app: AppHandle, webview: Webview, from: String, to_exclusive: String) -> Result<Vec<DesktopEvent>, String> {
    check_page(&app, &webview)?;
    let filter = outlook_busy::restrict_filter(&from, &to_exclusive).ok_or("날짜 형식이 올바르지 않습니다")?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        let own = load(&app).into_values().map(|p| p.entry_id).collect();
        crate::outlook_com::read(&filter, &own)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn outlook_busy_sync(app: AppHandle, webview: Webview, wanted: Vec<Wanted>, subject: String) -> Result<Report, String> {
    check_page(&app, &webview)?;
    let subject = subject.trim().chars().take(40).collect::<String>();
    if subject.is_empty() {
        return Err("바쁨 문구가 비어 있습니다".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        let mut rows = load(&app);
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
        let (ops, forget) = outlook_busy::plan(&rows, &wanted, &subject, now);
        let results = if ops.is_empty() { Ok(vec![]) } else { crate::outlook_com::run(&ops) };
        let rep = match results {
            Ok(res) => outlook_busy::apply(&mut rows, &ops, &res, &forget),
            Err(e) => {
                // Outlook could not be reached at all: keep the map, still drop rows that are only forgotten.
                let mut rep = outlook_busy::apply(&mut rows, &[], &[], &forget);
                rep.error = Some(e);
                rep
            }
        };
        save(&app, &rows)?;
        Ok(rep)
    })
    .await
    .map_err(|e| e.to_string())?
}
