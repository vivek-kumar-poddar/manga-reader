use tauri::AppHandle;

use crate::commands::config::record_opened_root_sync;
use crate::commands::fs::{FsError, LibraryDiscovery, discover_library_core};
use crate::commands::window::{ImportProgress, ImportProgressThrottle};
use crate::import::ChapterPreviewDto;
use crate::indexing::ScanProgress;

use super::types::DesktopSourceDiscoveryDto;

pub fn extract_folder_title(folder_path: &str) -> String {
    let trimmed = folder_path.trim().trim_end_matches(['/', '\\']);
    if trimmed.is_empty() {
        return folder_path.to_string();
    }
    trimmed
        .rsplit(['/', '\\'])
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or(trimmed)
        .to_string()
}

pub fn build_desktop_source_discovery(
    folder_path: &str,
    discovery: &LibraryDiscovery,
) -> DesktopSourceDiscoveryDto {
    let title = extract_folder_title(folder_path);
    let local_path = if discovery.root_path.trim().is_empty() {
        folder_path.to_string()
    } else {
        discovery.root_path.clone()
    };
    let chapters = discovery
        .titles
        .first()
        .map(|t| {
            t.chapters
                .iter()
                .map(|c| ChapterPreviewDto {
                    name: c.name.clone(),
                    page_count: c.pages.len(),
                })
                .collect()
        })
        .unwrap_or_default();

    DesktopSourceDiscoveryDto {
        title,
        local_path,
        candidate_count: discovery.total_files,
        chapters,
    }
}

pub async fn discover_desktop_source_core(
    app: &AppHandle,
    folder_path: &str,
    scan_id: Option<&str>,
    on_progress: &(dyn Fn(ScanProgress) -> Result<(), ()> + Send + Sync),
) -> Result<DesktopSourceDiscoveryDto, FsError> {
    let taskbar_progress = ImportProgress::start(app);
    let folder_title = extract_folder_title(folder_path);

    let throttle = ImportProgressThrottle::default();
    let progress_cb = |done: usize, total: usize| -> Result<(), ()> {
        let at_boundary = done == 0 || (total > 0 && done >= total);
        if throttle.should_emit("discover", at_boundary)? {
            taskbar_progress.update_counts(done, total);
            on_progress(ScanProgress {
                phase: "discover".to_string(),
                done,
                total,
                title: folder_title.clone(),
            })?;
        }
        Ok(())
    };

    let discovery = discover_library_core(app, folder_path, scan_id, Some(&progress_cb)).await?;
    let mut dto = build_desktop_source_discovery(folder_path, &discovery.library);
    dto.chapters = discovery
        .preview_counts
        .into_iter()
        .map(|(name, page_count)| ChapterPreviewDto { name, page_count })
        .collect();
    let app_for_history = app.clone();
    let selected_folder = folder_path.to_owned();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        record_opened_root_sync(&app_for_history, &selected_folder)
    })
    .await;

    let _ = on_progress(ScanProgress {
        phase: "discover".to_string(),
        done: dto.candidate_count,
        total: dto.candidate_count,
        title: dto.title.clone(),
    });

    Ok(dto)
}
