use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::UNIX_EPOCH;

use rayon::prelude::*;
use rusqlite::OptionalExtension;
use tauri::{AppHandle, Manager};

use crate::commands::fs::{
    AllowedRoots, SCAN_BATCH_SIZE, parse_image_dimensions, with_background_io,
};

use super::types::{PageDto, PrepareChapterDto, ScanIssue, ScanProgress};

pub async fn prepare_chapter_core(
    app: &AppHandle,
    manga_id: &str,
    chapter_index: usize,
    job_id: Option<&str>,
    on_progress: Option<&tauri::ipc::Channel<ScanProgress>>,
    external_cancel: Option<Arc<AtomicBool>>,
) -> Result<PrepareChapterDto, String> {
    let scan_mgr = app.state::<crate::commands::fs::ScanManager>();
    let handle = job_id.map(|id| scan_mgr.register(id));

    struct JobGuard<'a> {
        mgr: &'a crate::commands::fs::ScanManager,
        id: Option<&'a str>,
    }
    impl<'a> Drop for JobGuard<'a> {
        fn drop(&mut self) {
            if let Some(id) = self.id {
                self.mgr.unregister(id);
            }
        }
    }
    let _guard = JobGuard {
        mgr: &scan_mgr,
        id: job_id,
    };

    let check_cancelled = |handle: Option<&crate::commands::fs::ScanHandle>,
                           ext: Option<&Arc<AtomicBool>>|
     -> Result<(), String> {
        if let Some(h) = handle {
            if h.flag.load(Ordering::Relaxed) || *h.receiver.borrow() {
                return Err("Indexing cancelled".to_string());
            }
        }
        if let Some(flag) = ext {
            if flag.load(Ordering::Relaxed) {
                return Err("Indexing cancelled".to_string());
            }
        }
        Ok(())
    };

    check_cancelled(handle.as_ref(), external_cancel.as_ref())?;

    let db_state = app
        .try_state::<crate::db::DbState>()
        .ok_or_else(|| "Database state not initialized".to_string())?;

    let id_clone = manga_id.to_string();
    let mut chapter_data = db_state
        .read(move |conn| crate::db::get_chapter_for_prep(conn, &id_clone, chapter_index))
        .await
        .map_err(|e| format!("Failed to read chapter: {e}"))?
        .ok_or_else(|| format!("Manga '{manga_id}' not found"))?;

    let local_path_str = chapter_data
        .local_path
        .clone()
        .ok_or_else(|| "Desktop manga is missing localPath".to_string())?;

    let app_for_root = app.clone();
    let root_for_check = local_path_str.clone();
    let root_path = tauri::async_runtime::spawn_blocking(move || {
        let root = dunce::canonicalize(Path::new(root_for_check.trim()))
            .map_err(|e| format!("Failed to resolve manga root path: {e}"))?;
        if !app_for_root.state::<AllowedRoots>().is_allowed(&root) {
            return Err(format!(
                "Path '{}' is not under an allowed library root",
                root.display()
            ));
        }
        Ok(root)
    })
    .await
    .map_err(|e| format!("Root check task join error: {e}"))??;

    if chapter_index >= chapter_data.chapter_count {
        return Ok(PrepareChapterDto {
            pages: Vec::new(),
            updated: false,
            updated_at: chapter_data.updated_at,
            revision: chapter_data.revision,
            issues: Vec::new(),
        });
    }

    let title_name = chapter_data.title.clone();
    let pending_items: Vec<(usize, String)> = chapter_data
        .pages
        .iter()
        .enumerate()
        .filter(|(_, p)| p.dimensions_pending.unwrap_or(false) || p.width == 0 || p.height == 0)
        .map(|(idx, p)| (idx, p.path.clone()))
        .collect();

    let background = external_cancel.is_some();
    let total_pending = pending_items.len();
    let mut issues = Vec::new();
    let mut resolved_updates: Vec<(usize, u32, u32, u64, f64)> = Vec::new();

    if total_pending > 0 {
        let mut done = 0;
        type PendingBatchResult = (usize, String, Result<(u32, u32, u64, f64), String>);
        for chunk in pending_items.chunks(SCAN_BATCH_SIZE) {
            check_cancelled(handle.as_ref(), external_cancel.as_ref())?;

            let chunk_vec = chunk.to_vec();
            let base = root_path.clone();
            let cancel = external_cancel
                .clone()
                .or_else(|| handle.as_ref().map(|h| h.flag.clone()));
            let batch_results: Vec<PendingBatchResult> =
                tauri::async_runtime::spawn_blocking(move || {
                    let read_header = |(idx, rel_path): (usize, String)| {
                        if cancel
                            .as_ref()
                            .is_some_and(|flag| flag.load(Ordering::Relaxed))
                        {
                            return (idx, rel_path, Err("Indexing cancelled".to_string()));
                        }
                        let resolved =
                            match crate::commands::fs::resolve_relative_path(&base, &rel_path) {
                                Ok(p) => p,
                                Err(e) => return (idx, rel_path, Err(e.to_string())),
                            };
                        let meta = match std::fs::metadata(&resolved) {
                            Ok(m) if m.is_file() && m.len() > 0 => m,
                            Ok(_) => return (idx, rel_path, Err("Empty file.".to_string())),
                            Err(e) => return (idx, rel_path, Err(e.to_string())),
                        };
                        let modified = meta
                            .modified()
                            .ok()
                            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                            .map(|d| d.as_millis() as f64)
                            .unwrap_or(0.0);
                        match parse_image_dimensions(&resolved) {
                            (Some(w), Some(h)) if w > 0 && h > 0 => {
                                (idx, rel_path, Ok((w, h, meta.len(), modified)))
                            }
                            _ => (
                                idx,
                                rel_path,
                                Err("Corrupt image or unreadable header.".to_string()),
                            ),
                        }
                    };
                    if background {
                        with_background_io(|| chunk_vec.into_iter().map(read_header).collect())
                    } else {
                        chunk_vec.into_par_iter().map(read_header).collect()
                    }
                })
                .await
                .map_err(|e| format!("Prepare task join error: {e}"))?;

            for (idx, rel_path, res) in batch_results {
                done += 1;
                match res {
                    Ok((w, h, size, modified)) => {
                        if let Some(page) = chapter_data.pages.get_mut(idx) {
                            page.width = w;
                            page.height = h;
                            page.size = Some(size);
                            page.modified = Some(modified);
                            page.dimensions_pending = Some(false);
                            resolved_updates.push((idx, w, h, size, modified));
                        }
                    }
                    Err(reason) => {
                        issues.push(ScanIssue {
                            path: rel_path,
                            reason,
                        });
                    }
                }
            }

            if let Some(ch) = on_progress {
                let _ = ch.send(ScanProgress {
                    phase: "index".to_string(),
                    done,
                    total: total_pending,
                    title: title_name.clone(),
                });
            }

            tokio::task::yield_now().await;
        }
    }

    check_cancelled(handle.as_ref(), external_cancel.as_ref())?;

    let updated = !resolved_updates.is_empty();
    if updated {
        let id_save = manga_id.to_string();
        let revision = chapter_data.revision;
        let updated_at = chapter_data.updated_at;
        let cancel = external_cancel.or_else(|| handle.as_ref().map(|h| h.flag.clone()));
        db_state
            .write(move |conn| {
                if cancel
                    .as_ref()
                    .is_some_and(|flag| flag.load(Ordering::Relaxed))
                {
                    return Err(crate::db::DbError::Task("Indexing cancelled".into()));
                }
                let current = conn
                    .query_row(
                        "SELECT local_path, revision FROM manga WHERE id = ?1",
                        [&id_save],
                        |row| Ok((row.get::<_, Option<String>>(0)?, row.get::<_, u64>(1)?)),
                    )
                    .optional()?;
                if current != Some((Some(local_path_str), revision)) {
                    return Err(crate::db::DbError::Task(
                        "Title changed during chapter indexing".into(),
                    ));
                }
                crate::db::save_prepared_chapter_pages(
                    conn,
                    &id_save,
                    chapter_index,
                    &resolved_updates,
                    updated_at,
                )
            })
            .await
            .map_err(|e| format!("Failed to save prepared chapter: {e}"))?;
    }

    let pages = if background {
        Vec::new()
    } else {
        chapter_data
            .pages
            .into_iter()
            .map(|p| PageDto {
                name: p.name,
                path: p.path,
                width: p.width,
                height: p.height,
                size: p.size,
                modified: p.modified,
                dimensions_pending: p.dimensions_pending.unwrap_or(false),
            })
            .collect()
    };

    Ok(PrepareChapterDto {
        pages,
        updated,
        updated_at: chapter_data.updated_at,
        revision: chapter_data.revision,
        issues,
    })
}
