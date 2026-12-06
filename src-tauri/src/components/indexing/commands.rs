use std::path::Path;

use tauri::{AppHandle, Manager};

use crate::commands::fs::AllowedRoots;

use super::background::{
    BackgroundQueueState, enqueue_and_spawn_background, spawn_background_drain,
};
use super::chapter_prep::prepare_chapter_core;
use super::title_indexer::index_title_core;
use super::types::{IndexOptions, PrepareChapterDto, ScanProgress, TitleDto};

#[tauri::command]
pub async fn index_title(
    app: AppHandle,
    root: String,
    options: Option<IndexOptions>,
    on_progress: tauri::ipc::Channel<ScanProgress>,
) -> Result<TitleDto, String> {
    index_title_core(
        &app,
        &root,
        options,
        &|prog| on_progress.send(prog).map_err(|_| ()),
        None,
    )
    .await
}

#[tauri::command]
pub async fn prepare_chapter(
    app: AppHandle,
    manga_id: String,
    chapter_index: usize,
    job_id: Option<String>,
    on_progress: tauri::ipc::Channel<ScanProgress>,
) -> Result<PrepareChapterDto, String> {
    prepare_chapter_core(
        &app,
        &manga_id,
        chapter_index,
        job_id.as_deref(),
        Some(&on_progress),
        None,
    )
    .await
}

#[tauri::command]
pub async fn schedule_background(
    app: AppHandle,
    manga_id: String,
    priority_chapter: Option<usize>,
) -> Result<bool, String> {
    Ok(enqueue_and_spawn_background(
        &app,
        &manga_id,
        priority_chapter,
    ))
}

#[tauri::command]
pub async fn stop_background(app: AppHandle, manga_id: String) -> Result<(), String> {
    let bg_state = app.state::<BackgroundQueueState>();
    bg_state.stop(manga_id.trim());
    Ok(())
}

#[tauri::command]
pub async fn stop_all_background(app: AppHandle) -> Result<(), String> {
    let bg_state = app.state::<BackgroundQueueState>();
    bg_state.stop_all();
    Ok(())
}

#[tauri::command]
pub async fn resume_background(app: AppHandle) -> Result<usize, String> {
    let db_state = match app.try_state::<crate::db::DbState>() {
        Some(s) => s,
        None => return Ok(0),
    };

    let summaries = db_state
        .read(crate::db::list_library)
        .await
        .map_err(|e| e.to_string())?;

    let mut scheduled = 0;
    for summary in summaries {
        let id = summary.id.clone();
        if let Ok(Some(m)) = db_state
            .read(move |conn| crate::db::get_manga(conn, &id))
            .await
        {
            let has_pending = m.chapters.iter().any(|c| {
                c.pages
                    .iter()
                    .any(|p| p.dimensions_pending.unwrap_or(false) || p.width == 0 || p.height == 0)
            });
            if !has_pending {
                continue;
            }
            if let Some(ref lp) = m.local_path {
                if let Ok(canonical) = dunce::canonicalize(Path::new(lp.trim())) {
                    let allowed = app.state::<AllowedRoots>();
                    if canonical.is_dir() && allowed.is_allowed(&canonical) {
                        let bg_state = app.state::<BackgroundQueueState>();
                        if bg_state.enqueue(m.id, None) {
                            scheduled += 1;
                        }
                    }
                }
            }
        }
    }

    if scheduled > 0 {
        spawn_background_drain(app);
    }

    Ok(scheduled)
}
