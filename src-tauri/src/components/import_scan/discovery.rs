use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

use crate::commands::config::record_opened_root_sync;
use crate::commands::fs::{FsError, LibraryDiscovery, discover_library_core};
use crate::commands::window::apply_progress_bar;
use crate::import::ChapterPreviewDto;
use crate::indexing::ScanProgress;

use super::types::DesktopSourceDiscoveryDto;

const DISCOVERY_PROGRESS_THROTTLE: Duration = Duration::from_millis(80);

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

fn set_main_progress(app: &AppHandle, progress: f64) {
    if let Some(window) = app.get_webview_window("main") {
        apply_progress_bar(&window, progress);
    }
}

pub async fn discover_desktop_source_core(
    app: &AppHandle,
    folder_path: &str,
    scan_id: Option<&str>,
    on_progress: &(dyn Fn(ScanProgress) -> Result<(), ()> + Send + Sync),
) -> Result<DesktopSourceDiscoveryDto, FsError> {
    struct ProgressResetGuard<'a>(&'a AppHandle);
    impl<'a> Drop for ProgressResetGuard<'a> {
        fn drop(&mut self) {
            set_main_progress(self.0, -1.0);
        }
    }
    let _guard = ProgressResetGuard(app);

    let _ = record_opened_root_sync(app, folder_path);
    let folder_title = extract_folder_title(folder_path);
    set_main_progress(app, 2.0);

    let last_emit = Mutex::new(None::<Instant>);
    let progress_cb = |done: usize, total: usize| -> Result<(), ()> {
        let should_emit = {
            let mut last = last_emit.lock().unwrap();
            let now = Instant::now();
            let at_boundary = done == 0 || (total > 0 && done >= total);
            let elapsed = last
                .map(|t| now.duration_since(t) >= DISCOVERY_PROGRESS_THROTTLE)
                .unwrap_or(true);
            if at_boundary || elapsed {
                *last = Some(now);
                true
            } else {
                false
            }
        };

        if should_emit {
            let taskbar = if total > 0 {
                (done as f64 / total as f64).clamp(0.0, 1.0)
            } else {
                2.0
            };
            set_main_progress(app, taskbar);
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
    let dto = build_desktop_source_discovery(folder_path, &discovery);

    let _ = on_progress(ScanProgress {
        phase: "discover".to_string(),
        done: dto.candidate_count,
        total: dto.candidate_count,
        title: dto.title.clone(),
    });

    Ok(dto)
}
