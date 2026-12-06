use tauri::AppHandle;

use crate::commands::fs::FsError;
use crate::indexing::ScanProgress;

use super::discovery::discover_desktop_source_core;
use super::types::DesktopSourceDiscoveryDto;

#[tauri::command]
pub async fn discover_desktop_source(
    app: AppHandle,
    folder_path: String,
    scan_id: Option<String>,
    on_progress: tauri::ipc::Channel<ScanProgress>,
) -> Result<DesktopSourceDiscoveryDto, FsError> {
    discover_desktop_source_core(&app, &folder_path, scan_id.as_deref(), &|prog| {
        on_progress.send(prog).map_err(|_| ())
    })
    .await
}
