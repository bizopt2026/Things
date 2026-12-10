//! App updates: the saved server lists the newest version (`/download/windows-latest.json`) and serves the
//! installer. The updater plugin checks the installer's signature against the public key in tauri.conf.json before
//! anything runs. Only the saved server's own pages may call these commands, and only an https server is asked.

use serde::Serialize;
use tauri::ipc::Channel;
use std::path::PathBuf;

use tauri::{AppHandle, Manager, Url, Webview};
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_FAILED: &str = "업데이트를 확인하지 못했습니다";

#[derive(Serialize)]
pub struct Available {
    version: String,
    notes: String,
    date: Option<String>,
}

#[derive(Serialize)]
pub struct Check {
    current: String,
    available: Option<Available>,
}

#[derive(Serialize, Clone)]
pub struct Progress {
    received: u64,
    total: Option<u64>,
}

fn after_update_marker(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("updated"))
}

/// True once after an update installed from the button: the app should show its window even when started hidden.
pub fn just_updated(app: &AppHandle) -> bool {
    after_update_marker(app).is_some_and(|p| std::fs::remove_file(p).is_ok())
}

/// The newest version on the saved server, if it is newer than this app. The installer address is always rebuilt
/// on the saved server: the listed one only says which file.
async fn newest(app: &AppHandle) -> Result<Option<Update>, String> {
    let server = crate::server(app).ok_or("서버가 연결되어 있지 않습니다")?;
    let manifest = shell_core::update::manifest_url(&server).map_err(|e| format!("{CHECK_FAILED} ({e})"))?;
    let endpoint = Url::parse(&manifest).map_err(|_| CHECK_FAILED.to_string())?;
    let marker = after_update_marker(app);
    let updater = app
        .updater_builder()
        // The installer restarts the app with the arguments it was started with; at login that is --hidden,
        // which would bring the new version back in the tray only. The marker makes the next start show its window.
        .on_before_exit(move || {
            if let Some(p) = &marker {
                let _ = std::fs::write(p, "");
            }
        })
        .endpoints(vec![endpoint])
        .and_then(|b| b.build())
        .map_err(|e| format!("{CHECK_FAILED}: {e}"))?;
    let Some(mut update) = updater.check().await.map_err(|e| format!("{CHECK_FAILED}: {e}"))? else {
        return Ok(None);
    };
    let installer = shell_core::update::installer_url(&server, update.download_url.as_str()).map_err(str::to_string)?;
    update.download_url = Url::parse(&installer).map_err(|_| "설치 파일 주소가 올바르지 않습니다".to_string())?;
    Ok(Some(update))
}

/// This app's version, e.g. "0.2.0".
#[tauri::command]
pub fn shell_version(app: AppHandle, webview: Webview) -> Result<String, String> {
    crate::outlook::check_page(&app, &webview)?;
    Ok(app.package_info().version.to_string())
}

#[tauri::command]
pub async fn update_check(app: AppHandle, webview: Webview) -> Result<Check, String> {
    crate::outlook::check_page(&app, &webview)?;
    let available = newest(&app).await?.map(|u| Available {
        version: u.version.clone(),
        notes: u.body.clone().unwrap_or_default(),
        date: u.date.map(|d| d.date().to_string()),
    });
    Ok(Check { current: app.package_info().version.to_string(), available })
}

/// Downloads, verifies and runs the installer. On success the installer closes this app and starts the new one, so
/// only a failure comes back.
#[tauri::command]
pub async fn update_install(app: AppHandle, webview: Webview, on_progress: Channel<Progress>) -> Result<(), String> {
    crate::outlook::check_page(&app, &webview)?;
    let update = newest(&app).await?.ok_or("새 버전이 없습니다")?;
    let mut received = 0u64;
    update
        .download_and_install(
            |chunk, total| {
                received += chunk as u64;
                let _ = on_progress.send(Progress { received, total });
            },
            || {},
        )
        .await
        .map_err(|e| format!("업데이트하지 못했습니다: {e}"))
}
