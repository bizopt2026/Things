fn main() {
    // App commands are gated by capabilities: the local setup page may save the server address, and the
    // server's own pages may only sync Outlook busy time (see capabilities/).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["set_server", "outlook_busy_sync"])))
        .expect("failed to run tauri-build");
}
