use std::path::Path;

use tauri::{AppHandle, Manager};

use crate::commands::fs::AllowedRoots;

use super::background::{
    BackgroundQueueState, enqueue_and_spawn_background, spawn_background_drain,
};
use super::chapter_prep::prepare_chapter_core;
use super::title_indexer::{index_title_core, refresh_title_in_background};
use super::types::{IndexOptions, PrepareChapterDto, ScanProgress, TitleDto};

#[tauri::command]
pub async fn index_title(
    app: AppHandle,
    root: String,
    options: Option<IndexOptions>,
    on_progress: tauri::ipc::Channel<ScanProgress>,
) -> Result<TitleDto, String> {
    if let Some(options) = options
        .as_ref()
        .filter(|opts| opts.hard_refresh == Some(true))
    {
        let indexed = refresh_title_in_background(app.clone(), root, options.clone(), false)
            .await?
            .ok_or_else(|| "No changes to index".to_string())?;
        app.state::<BackgroundQueueState>().stop(&indexed.id);
        if indexed.has_pending_dimensions {
            enqueue_and_spawn_background(&app, &indexed.id, Some(indexed.last_chapter));
        }
        return Ok(indexed);
    }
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
pub async fn resume_background(app: AppHandle, manga_id: Option<String>) -> Result<usize, String> {
    let db_state = match app.try_state::<crate::db::DbState>() {
        Some(s) => s,
        None => return Ok(0),
    };

    let titles = db_state
        .read(crate::db::list_library)
        .await
        .map_err(|e| e.to_string())?;
    for title in titles
        .into_iter()
        .filter(|title| manga_id.as_ref().is_none_or(|id| title.id == *id))
    {
        let Some(path) = title.local_path else {
            continue;
        };
        let options = IndexOptions {
            target_id: Some(title.id),
            sort: title.sort,
            ..Default::default()
        };
        match refresh_title_in_background(app.clone(), path, options, true).await {
            Ok(Some(indexed)) => app.state::<BackgroundQueueState>().stop(&indexed.id),
            Ok(None) => {}
            Err(error) => eprintln!("Could not check manga folder at startup: {error}"),
        }
    }

    let candidates = db_state
        .read(crate::db::list_manga_with_pending_dimensions)
        .await
        .map_err(|e| e.to_string())?;

    let app_for_paths = app.clone();
    let scheduled = tauri::async_runtime::spawn_blocking(move || {
        let mut scheduled = 0;
        let allowed = app_for_paths.state::<AllowedRoots>();
        let bg_state = app_for_paths.state::<BackgroundQueueState>();
        for (id, local_path) in candidates {
            if manga_id.as_ref().is_some_and(|target| target != &id) {
                continue;
            }
            if let Some(ref lp) = local_path {
                if let Ok(canonical) = dunce::canonicalize(Path::new(lp.trim())) {
                    if canonical.is_dir()
                        && allowed.is_allowed(&canonical)
                        && bg_state.enqueue(id, None)
                    {
                        scheduled += 1;
                    }
                }
            }
        }
        scheduled
    })
    .await
    .map_err(|e| e.to_string())?;

    if scheduled > 0 {
        spawn_background_drain(app);
    }

    Ok(scheduled)
}
