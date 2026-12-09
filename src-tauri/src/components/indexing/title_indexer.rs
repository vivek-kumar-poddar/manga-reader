use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::OptionalExtension;
use tauri::{AppHandle, Emitter, Manager};

use crate::commands::fs::{
    ALLOWED_IMAGE_EXTENSIONS, AllowedRoots, IGNORED_FOLDER_NAMES, MAX_DEPTH, MAX_SCAN_FILES,
    SCAN_BATCH_SIZE, natural_order, parse_image_dimensions, with_background_io,
};

use super::background::BackgroundQueueState;
use super::matching::{
    chapter_match, generate_slug, manga_record_to_previous_dto, matching_position,
};
use super::types::{
    ChapterDto, IndexOptions, PageDto, PreviousPageDto, ScanIssue, ScanProgress, TitleDto,
};

#[derive(Debug, Clone)]
struct ScannedFile {
    rel_path: String,
    abs_path: PathBuf,
    name: String,
    size: u64,
    modified: f64,
    cached_width: Option<u32>,
    cached_height: Option<u32>,
}

pub async fn index_title_core(
    app: &AppHandle,
    root: &str,
    options: Option<IndexOptions>,
    on_progress: &(dyn Fn(ScanProgress) -> Result<(), ()> + Send + Sync),
    external_cancel: Option<(&Arc<AtomicBool>, &tokio::sync::watch::Receiver<bool>)>,
) -> Result<TitleDto, String> {
    index_title(app, root, options, on_progress, external_cancel, false)
        .await?
        .ok_or_else(|| "No changes to index".to_string())
}

pub(super) async fn refresh_title_in_background(
    app: AppHandle,
    root: String,
    options: IndexOptions,
    only_new_pages: bool,
) -> Result<Option<TitleDto>, String> {
    static REFRESH_SLOT: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let slot = REFRESH_SLOT.acquire().await.map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        with_background_io(|| {
            tauri::async_runtime::block_on(index_title(
                &app,
                &root,
                Some(options),
                &|_| Ok(()),
                None,
                only_new_pages,
            ))
        })
    })
    .await
    .map_err(|e| format!("Folder refresh task failed: {e}"))?
}

async fn index_title(
    app: &AppHandle,
    root: &str,
    options: Option<IndexOptions>,
    on_progress: &(dyn Fn(ScanProgress) -> Result<(), ()> + Send + Sync),
    external_cancel: Option<(&Arc<AtomicBool>, &tokio::sync::watch::Receiver<bool>)>,
    only_new_pages: bool,
) -> Result<Option<TitleDto>, String> {
    let app_for_root = app.clone();
    let root_input = root.trim().to_string();
    let root_path = tauri::async_runtime::spawn_blocking(move || {
        let root_path = dunce::canonicalize(&root_input)
            .map_err(|e| format!("Failed to resolve target path '{}': {e}", root_input))?;
        if !root_path.is_dir() {
            return Err(format!(
                "Target path '{}' is not an existing directory",
                root_input
            ));
        }
        if !app_for_root.state::<AllowedRoots>().is_allowed(&root_path) {
            return Err(format!(
                "Path '{}' is not under an allowed library root",
                root_path.display()
            ));
        }
        Ok(root_path)
    })
    .await
    .map_err(|e| format!("Root check task join error: {e}"))??;

    let opts = options.unwrap_or_default();
    let hard_refresh = opts.hard_refresh.unwrap_or(false);
    let maintenance = hard_refresh || only_new_pages;
    let add_separately = opts.add_separately && opts.target_id.is_none() && !maintenance;
    let mut sort_mode = opts.sort.unwrap_or_else(|| "natural".to_string());
    let warm_count = if maintenance {
        usize::MAX
    } else {
        opts.warm_chapters.unwrap_or(20)
    };

    if let Some(tid) = opts.target_id.as_ref().filter(|_| !maintenance) {
        if let Some(bg) = app.try_state::<BackgroundQueueState>() {
            bg.stop(tid);
        }
    }
    if !maintenance && let Some(ref prev) = opts.previous {
        if let Some(bg) = app.try_state::<BackgroundQueueState>() {
            bg.stop(&prev.id);
        }
    }

    let scan_mgr = app.state::<crate::commands::fs::ScanManager>();
    let owned_handle = if external_cancel.is_none() {
        opts.job_id.as_deref().map(|id| scan_mgr.register(id))
    } else {
        None
    };
    let cancel_flag = external_cancel
        .map(|(flag, _)| Arc::clone(flag))
        .or_else(|| owned_handle.as_ref().map(|h| Arc::clone(&h.flag)));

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
        id: if external_cancel.is_none() {
            opts.job_id.as_deref()
        } else {
            None
        },
    };

    let is_cancelled = || -> bool {
        if let Some((flag, rx)) = external_cancel {
            return flag.load(Ordering::Relaxed) || *rx.borrow();
        }
        if let Some(ref h) = owned_handle {
            return h.flag.load(Ordering::Relaxed) || *h.receiver.borrow();
        }
        false
    };

    let check_cancelled = || -> Result<(), String> {
        if is_cancelled() {
            return Err("Indexing cancelled".to_string());
        }
        Ok(())
    };

    // Two titles can warm independently without making every submitted import resident.
    static IMPORT_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
    let _import_slot = if let Some(mut cancelled) = external_cancel
        .map(|(_, receiver)| receiver.clone())
        .or_else(|| owned_handle.as_ref().map(|handle| handle.receiver.clone()))
    {
        tokio::select! {
            permit = IMPORT_SLOTS.acquire() => permit,
            _ = cancelled.wait_for(|cancelled| *cancelled) => return Err("Indexing cancelled".into()),
        }
    } else {
        IMPORT_SLOTS.acquire().await
    }.map_err(|e| e.to_string())?;
    check_cancelled()?;

    let folder_name = root_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "Manga".to_string());

    let root_clone = root_path.clone();

    // 0. Load previous manga from SQLite off the async executor thread if not provided in options
    let mut previous_manga = opts.previous;
    let mut previous_progress = None;
    if previous_manga.is_none() && !add_separately {
        if let Some(db_state) = app.try_state::<crate::db::DbState>() {
            let existing = db_state
                .get_previous_manga_for_indexing(
                    opts.target_id.clone(),
                    root_path.to_string_lossy().into_owned(),
                )
                .await
                .map_err(|e| format!("Failed to load existing title: {e}"))?;
            if let Some((record, progress)) = existing {
                if maintenance
                    && (record.local_path.as_deref().is_none_or(|path| {
                        !crate::commands::fs::PathIdentity::new(path).matches(
                            &crate::commands::fs::PathIdentity::new(&root_path.to_string_lossy()),
                        )
                    }))
                {
                    return Err("The saved folder changed. Reopen the library and retry.".into());
                }
                if !maintenance && let Some(bg) = app.try_state::<BackgroundQueueState>() {
                    bg.stop(&record.id);
                }
                if maintenance {
                    sort_mode = record.sort.clone().unwrap_or_else(|| "natural".to_string());
                }
                previous_progress = Some(progress);
                previous_manga = Some(manga_record_to_previous_dto(record));
            }
        }
    }
    if maintenance && (previous_manga.is_none() || previous_progress.is_none()) {
        return Err("The saved title is unavailable.".into());
    }
    let previous_revision = previous_manga
        .as_ref()
        .map(|manga| manga.revision.unwrap_or(1));

    // 1. Check for retained discovery snapshot to eliminate duplicate walkdir and dimension parsing
    let (mut scanned_files, mut traversal_issues) = if !maintenance
        && let Some(discovery_state) = app.try_state::<crate::commands::fs::DiscoveryState>()
    {
        if let Some(snapshot) = discovery_state.get_for_path(&root_path) {
            if snapshot
                .candidates
                .iter()
                .any(|page| Path::new(&page.absolute_path).starts_with(&root_path))
            {
                let root_clone2 = root_path.clone();
                let cancel_clone = cancel_flag.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let mut files = Vec::new();
                    let mut issues = Vec::new();
                    for c in snapshot
                        .candidates
                        .iter()
                        .filter(|page| Path::new(&page.absolute_path).starts_with(&root_clone2))
                    {
                        if let Some(ref cf) = cancel_clone {
                            if cf.load(Ordering::Relaxed) {
                                break;
                            }
                        }
                        let abs = PathBuf::from(&c.absolute_path);
                        let meta = match std::fs::metadata(&abs) {
                            Ok(m) => m,
                            Err(e) => {
                                issues.push(ScanIssue {
                                    path: c.absolute_path.clone(),
                                    reason: format!("File missing on commit: {e}"),
                                });
                                continue;
                            }
                        };
                        if !meta.is_file() {
                            continue;
                        }
                        let mtime = meta
                            .modified()
                            .ok()
                            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                            .map(|d| d.as_millis() as f64)
                            .unwrap_or(0.0);
                        let size = meta.len();

                        let rel = match abs.strip_prefix(&root_clone2) {
                            Ok(p) => p.to_string_lossy().replace('\\', "/"),
                            Err(_) => c.relative_path.clone(),
                        };

                        let name = abs
                            .file_name()
                            .map(|n| n.to_string_lossy().to_string())
                            .unwrap_or_else(|| rel.clone());

                        let (w, h) = if size == c.size
                            && (mtime - c.modified).abs() < 1000.0
                            && c.width.is_some()
                            && c.height.is_some()
                        {
                            (c.width, c.height)
                        } else {
                            (None, None)
                        };

                        files.push(ScannedFile {
                            rel_path: rel,
                            abs_path: abs,
                            name,
                            size,
                            modified: mtime,
                            cached_width: w,
                            cached_height: h,
                        });
                    }
                    (files, issues)
                })
                .await
                .unwrap_or_else(|_| (Vec::new(), Vec::new()))
            } else {
                (Vec::new(), Vec::new())
            }
        } else {
            (Vec::new(), Vec::new())
        }
    } else {
        (Vec::new(), Vec::new())
    };

    // If no retained snapshot or snapshot had no valid files, run standard recursive walkdir scan
    if scanned_files.is_empty() {
        let cancel_clone = cancel_flag.clone();
        let (files, issues) = tauri::async_runtime::spawn_blocking(move || {
            let scan = || {
            let mut files = Vec::new();
            let mut issues = Vec::new();
            let walker = walkdir::WalkDir::new(&root_clone)
                .max_depth(MAX_DEPTH)
                .follow_links(false)
                .into_iter()
                .filter_entry(|entry| {
                    if entry.depth() == 0 {
                        return true;
                    }
                    let name = entry.file_name().to_string_lossy().to_lowercase();
                    if entry.file_type().is_dir() {
                        if name.starts_with('.') || IGNORED_FOLDER_NAMES.contains(&name.as_str()) {
                            return false;
                        }
                    }
                    true
                });

            for entry_res in walker {
                if let Some(ref cf) = cancel_clone {
                    if cf.load(Ordering::Relaxed) {
                        break;
                    }
                }
                if files.len() >= MAX_SCAN_FILES {
                    issues.push(ScanIssue {
                        path: root_clone.to_string_lossy().to_string(),
                        reason: format!(
                            "Reached maximum scan limit of {MAX_SCAN_FILES} files; scan results may be incomplete"
                        ),
                    });
                    break;
                }
                let entry = match entry_res {
                    Ok(e) => e,
                    Err(err) => {
                        let p = err
                            .path()
                            .map(|p| p.to_string_lossy().to_string())
                            .unwrap_or_else(|| "unknown".to_string());
                        issues.push(ScanIssue {
                            path: p,
                            reason: err.to_string(),
                        });
                        continue;
                    }
                };

                if !entry.file_type().is_file() {
                    continue;
                }

                let file_path = entry.path();
                let ext = match file_path.extension() {
                    Some(e) => e.to_string_lossy().to_lowercase(),
                    None => continue,
                };

                if !ALLOWED_IMAGE_EXTENSIONS.contains(&ext.as_str()) {
                    continue;
                }

                let metadata = match entry.metadata() {
                    Ok(m) => m,
                    Err(err) => {
                        issues.push(ScanIssue {
                            path: file_path.to_string_lossy().to_string(),
                            reason: format!("Failed to read metadata: {err}"),
                        });
                        continue;
                    }
                };

                let rel_path = match file_path.strip_prefix(&root_clone) {
                    Ok(p) => p.to_string_lossy().replace('\\', "/"),
                    Err(_) => continue,
                };

                let file_name = file_path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| rel_path.clone());

                let modified = metadata
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as f64)
                    .unwrap_or(0.0);

                files.push(ScannedFile {
                    rel_path,
                    abs_path: file_path.to_path_buf(),
                    name: file_name,
                    size: metadata.len(),
                    modified,
                    cached_width: None,
                    cached_height: None,
                });
            }
            (files, issues)
            };
            if maintenance { with_background_io(scan) } else { scan() }
        })
        .await
        .map_err(|e| format!("Scan error: {e}"))?;

        scanned_files = files;
        traversal_issues.extend(issues);
    }

    check_cancelled()?;

    if maintenance && !traversal_issues.is_empty() {
        return Err(format!(
            "Could not fully scan the folder. {}",
            traversal_issues[0].reason
        ));
    }
    let total_scanned = scanned_files.len();
    if total_scanned == 0 {
        return Err("No image pages found in this selection.".to_string());
    }

    if on_progress(ScanProgress {
        phase: "discover".to_string(),
        done: total_scanned,
        total: total_scanned,
        title: folder_name.clone(),
    })
    .is_err()
    {
        if let Some(ref flag) = cancel_flag {
            flag.store(true, Ordering::Relaxed);
        }
        return Err("Indexing cancelled: progress channel disconnected".to_string());
    }

    // 2. Build lookup for previous dimensions reuse
    let mut old_pages_map: HashMap<&str, &PreviousPageDto> = HashMap::new();
    if let Some(ref prev) = previous_manga {
        for ch in &prev.chapters {
            for pg in &ch.pages {
                old_pages_map.insert(pg.path.as_str(), pg);
            }
        }
    }

    // 3. Chapter grouping and cover detection
    let mut cover_candidate: Option<PathBuf> = None;
    let mut grouped_pages: HashMap<String, Vec<PageDto>> = HashMap::new();
    let mut reused_count = 0;

    let has_multiple_files = total_scanned > 1;

    for file in scanned_files {
        let parts: Vec<&str> = file.rel_path.split('/').collect();
        let is_root = parts.len() == 1;

        if is_root && has_multiple_files {
            let lower = file.name.to_lowercase();
            if lower.starts_with("cover.") || lower.starts_with("thumbnail.") {
                if cover_candidate.is_none() {
                    cover_candidate = Some(file.abs_path);
                }
                continue;
            }
        }

        let chapter_name = if is_root {
            "Root pages".to_string()
        } else {
            parts[..parts.len() - 1].join(" / ")
        };

        let mut width = 800;
        let mut height = 1200;
        let mut dimensions_pending = true;

        if let (Some(w), Some(h)) = (file.cached_width, file.cached_height) {
            if w > 0 && h > 0 {
                width = w;
                height = h;
                dimensions_pending = false;
                reused_count += 1;
            }
        } else if let Some(cached) = old_pages_map.get(file.rel_path.as_str()) {
            if maintenance {
                width = cached.width.filter(|w| *w > 0).unwrap_or(width);
                height = cached.height.filter(|h| *h > 0).unwrap_or(height);
            }
            let not_pending = !cached.dimensions_pending.unwrap_or(false);
            let size_matches = cached.size == Some(file.size);
            let mtime_matches = cached
                .modified
                .map(|m| (m - file.modified).abs() < 1000.0)
                .unwrap_or(false);

            if !hard_refresh && not_pending && size_matches && mtime_matches {
                if let (Some(w), Some(h)) = (cached.width, cached.height) {
                    if w > 0 && h > 0 {
                        width = w;
                        height = h;
                        dimensions_pending = false;
                        reused_count += 1;
                    }
                }
            }
        }

        grouped_pages
            .entry(chapter_name)
            .or_default()
            .push(PageDto {
                name: file.name,
                path: file.rel_path,
                width,
                height,
                size: Some(file.size),
                modified: Some(file.modified),
                dimensions_pending,
            });
    }

    if only_new_pages
        && !grouped_pages
            .values()
            .flatten()
            .any(|page| !old_pages_map.contains_key(page.path.as_str()))
    {
        return Ok(None);
    }
    drop(old_pages_map);

    if grouped_pages.is_empty() {
        return Err("No valid chapters or readable pages found in selection.".to_string());
    }

    // 4. Sort chapter names according to sort option
    let sort_cmp = |a: &str, b: &str| -> std::cmp::Ordering {
        match sort_mode.as_str() {
            "name" => a.cmp(b),
            "reverse" => natural_order(b, a),
            _ => natural_order(a, b),
        }
    };

    let mut chapter_names: Vec<String> = grouped_pages.keys().cloned().collect();
    chapter_names.sort_by(|a, b| sort_cmp(a, b));

    // Sort pages within each chapter
    for pages in grouped_pages.values_mut() {
        pages.sort_by(|a, b| sort_cmp(&a.name, &b.name));
    }

    // 5. Dimension extraction for warm chapters (first N chapters, default 20)
    let warm_names: Vec<String> = chapter_names.iter().take(warm_count).cloned().collect();

    // Collect pending pages from warm chapters
    let mut pending_warm: Vec<(String, PathBuf)> = Vec::new();
    for name in &warm_names {
        if let Some(pages) = grouped_pages.get(name) {
            for p in pages {
                if p.dimensions_pending {
                    let abs = root_path.join(p.path.replace('/', std::path::MAIN_SEPARATOR_STR));
                    pending_warm.push((p.path.clone(), abs));
                }
            }
        }
    }

    let progress_title = if maintenance {
        folder_name.clone()
    } else {
        format!("{folder_name} · first {warm_count} chapters")
    };
    let total_pending = pending_warm.len();
    if total_pending > 0 {
        if on_progress(ScanProgress {
            phase: "index".to_string(),
            done: 0,
            total: total_pending,
            title: progress_title.clone(),
        })
        .is_err()
        {
            if let Some(ref flag) = cancel_flag {
                flag.store(true, Ordering::Relaxed);
            }
            return Err("Indexing cancelled: progress channel disconnected".to_string());
        }

        let mut done = 0;
        let mut parsed_results: HashMap<String, (u32, u32)> = HashMap::with_capacity(total_pending);

        for chunk in pending_warm.chunks(SCAN_BATCH_SIZE) {
            check_cancelled()?;

            let chunk_vec = chunk.to_vec();
            let cancel = cancel_flag.clone();
            let parsed_batch: Vec<(String, Option<u32>, Option<u32>)> =
                tauri::async_runtime::spawn_blocking(move || {
                    with_background_io(|| {
                        chunk_vec
                            .into_iter()
                            .take_while(|_| {
                                !cancel
                                    .as_ref()
                                    .is_some_and(|flag| flag.load(Ordering::Relaxed))
                            })
                            .map(|(rel, abs)| {
                                let (w, h) = parse_image_dimensions(&abs);
                                (rel, w, h)
                            })
                            .collect()
                    })
                })
                .await
                .map_err(|e| format!("Parse join error: {e}"))?;

            check_cancelled()?;
            done += parsed_batch.len();
            for (rel, w, h) in parsed_batch {
                if let (Some(width), Some(height)) = (w, h) {
                    if width > 0 && height > 0 {
                        parsed_results.insert(rel, (width, height));
                    } else if !maintenance {
                        traversal_issues.push(ScanIssue {
                            path: rel,
                            reason: "Zero or invalid image dimensions in header".to_string(),
                        });
                    }
                } else if !maintenance {
                    traversal_issues.push(ScanIssue {
                        path: rel,
                        reason: "Could not parse image dimensions from header".to_string(),
                    });
                }
            }

            if on_progress(ScanProgress {
                phase: "index".to_string(),
                done,
                total: total_pending,
                title: progress_title.clone(),
            })
            .is_err()
            {
                if let Some(ref flag) = cancel_flag {
                    flag.store(true, Ordering::Relaxed);
                }
                return Err("Indexing cancelled: progress channel disconnected".to_string());
            }
            tokio::task::yield_now().await;
        }

        // Apply parsed dimensions back to warm chapters
        for name in &warm_names {
            if let Some(pages) = grouped_pages.get_mut(name) {
                pages.retain_mut(|p| {
                    if !p.dimensions_pending {
                        return true;
                    }
                    if let Some(&(w, h)) = parsed_results.get(&p.path) {
                        p.width = w;
                        p.height = h;
                        p.dimensions_pending = false;
                        true
                    } else {
                        maintenance
                    }
                });
            }
        }
    }

    grouped_pages.retain(|_, pages| !pages.is_empty());
    chapter_names.retain(|name| grouped_pages.contains_key(name));

    if chapter_names.is_empty() {
        return Err(if let Some(first_issue) = traversal_issues.first() {
            format!(
                "No readable pages. {}: {}",
                first_issue.path, first_issue.reason
            )
        } else {
            "No image pages found in this selection.".to_string()
        });
    }

    check_cancelled()?;

    // Read the newest reading state after the slow filesystem work.
    if maintenance && let Some(db) = app.try_state::<crate::db::DbState>() {
        let (record, progress) = db
            .get_previous_manga_for_indexing(
                opts.target_id.clone(),
                root_path.to_string_lossy().into_owned(),
            )
            .await
            .map_err(|error| error.to_string())?
            .filter(|(record, _)| Some(record.revision.unwrap_or(1)) == previous_revision)
            .ok_or_else(|| {
                "The saved title changed during indexing. Retry to preserve the latest changes."
                    .to_string()
            })?;
        previous_progress = Some(progress);
        previous_manga = Some(manga_record_to_previous_dto(record));
    }

    // 6. Re-link matching and chapters construction
    let old_chapters: HashMap<_, _> = previous_manga
        .iter()
        .flat_map(|m| &m.chapters)
        .map(|chapter| (chapter.name.as_str(), chapter))
        .collect();
    let mut final_chapters = Vec::with_capacity(chapter_names.len());

    for name in chapter_names {
        let pages = grouped_pages.remove(&name).unwrap_or_default();
        let old_match = old_chapters
            .get(name.as_str())
            .copied()
            .or_else(|| chapter_match(&name, &pages, previous_manga.as_ref()));

        let (read, position, bookmarks) = if let Some(old) = old_match {
            let read = old.read.unwrap_or(false)
                && (maintenance || {
                    let old_names: HashSet<_> = old.pages.iter().map(|p| p.name.as_str()).collect();
                    pages.iter().all(|p| old_names.contains(p.name.as_str()))
                });

            let position = old
                .position
                .as_ref()
                .and_then(|pos| matching_position(pos, &pages, &old.pages));

            let bookmarks = old
                .bookmarks
                .as_ref()
                .map(|bms| {
                    bms.iter()
                        .filter_map(|bm| matching_position(bm, &pages, &old.pages))
                        .collect()
                })
                .unwrap_or_default();

            (read, position, bookmarks)
        } else {
            (false, None, Vec::new())
        };

        final_chapters.push(ChapterDto {
            name,
            pages,
            read,
            position,
            bookmarks,
        });
    }

    // 7. Cover identification, thumbnail generation, and SQLite commit off the async thread
    let first_page_abs = final_chapters
        .first()
        .and_then(|c| c.pages.first())
        .map(|p| root_path.join(p.path.replace('/', std::path::MAIN_SEPARATOR_STR)));

    let cover_abs = cover_candidate.or(first_page_abs);

    let title_name = opts
        .title
        .as_ref()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .or_else(|| previous_manga.as_ref().map(|p| p.title.clone()))
        .unwrap_or_else(|| folder_name.clone());

    let manga_id = previous_manga
        .as_ref()
        .map(|p| p.id.clone())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

    let base_slug = generate_slug(&title_name);
    let preserve_prev_slug = previous_manga.as_ref().and_then(|prev| {
        if opts.title.as_deref().map(|t| t.trim()) == Some(prev.title.as_str())
            || opts.title.is_none()
        {
            prev.slug.clone()
        } else {
            None
        }
    });

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as f64;

    let added_at = previous_manga
        .as_ref()
        .and_then(|p| p.added_at)
        .unwrap_or(now);

    let revision = previous_manga
        .as_ref()
        .and_then(|p| p.revision)
        .map(|r| r + 1)
        .unwrap_or(1);

    let last_chapter = previous_manga.as_ref().map_or(0, |previous| {
        let index = previous.last_chapter.unwrap_or(0);
        previous
            .chapters
            .get(index)
            .and_then(|old| {
                final_chapters
                    .iter()
                    .position(|chapter| chapter.name == old.name)
            })
            .unwrap_or_else(|| index.min(final_chapters.len().saturating_sub(1)))
    });

    let final_cover_path = cover_abs.as_ref().map(|p| p.to_string_lossy().to_string());

    let chapter_count = final_chapters.len();
    let page_count = final_chapters.iter().map(|c| c.pages.len()).sum();
    let has_pending = final_chapters
        .iter()
        .any(|c| c.pages.iter().any(|p| p.dimensions_pending));

    let app_for_commit = app.clone();
    let manga_id_for_commit = manga_id.clone();
    let title_for_commit = title_name.clone();
    let root_str_for_commit = root_path.to_string_lossy().to_string();
    let sort_for_commit = sort_mode.clone();
    let committed_chapters = if maintenance {
        std::mem::take(&mut final_chapters)
    } else {
        final_chapters.clone()
    };
    let chapters_for_commit: Vec<crate::db::ChapterRecord> = committed_chapters
        .into_iter()
        .map(|c| crate::db::ChapterRecord {
            id: None,
            name: c.name,
            pages: c
                .pages
                .into_iter()
                .map(|p| crate::db::PageRecord {
                    name: p.name,
                    path: p.path,
                    width: p.width,
                    height: p.height,
                    size: p.size,
                    modified: p.modified,
                    dimensions_pending: Some(p.dimensions_pending),
                })
                .collect(),
            read: c.read,
            position: c.position.map(|p| crate::db::PositionRecord {
                page: p.page as u32,
                path: p.path,
                fraction: p.fraction.unwrap_or(0.0),
                manga_bookmark: p.manga_bookmark,
                timestamp: p.timestamp,
            }),
            bookmarks: Some(
                c.bookmarks
                    .into_iter()
                    .map(|b| crate::db::PositionRecord {
                        page: b.page as u32,
                        path: b.path,
                        fraction: b.fraction.unwrap_or(0.0),
                        manga_bookmark: b.manga_bookmark,
                        timestamp: b.timestamp,
                    })
                    .collect(),
            ),
        })
        .collect();

    let slug = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let mut rec = crate::db::MangaRecord {
            id: manga_id_for_commit,
            slug: preserve_prev_slug,
            title: title_for_commit,
            local_path: Some(root_str_for_commit),
            last_chapter,
            added_at,
            updated_at: now,
            revision: Some(revision),
            sort: Some(sort_for_commit),
            chapters: chapters_for_commit,
        };
        let check_cancelled = || {
            if cancel_flag
                .as_ref()
                .is_some_and(|flag| flag.load(Ordering::Relaxed))
            {
                Err("Indexing cancelled".to_string())
            } else {
                Ok(())
            }
        };
        check_cancelled()?;

        if let Some(db_state) = app_for_commit.try_state::<crate::db::DbState>() {
            let mut conn = db_state.writer.lock().map_err(|e| e.to_string())?;
            check_cancelled()?;
            if let Some(revision) = previous_revision {
                let current = conn.query_row(
                    "SELECT revision FROM manga WHERE id = ?1",
                    [&rec.id],
                    |row| row.get::<_, u64>(0),
                ).optional().map_err(|e| e.to_string())?;
                let progress_changed = if let Some(previous) = previous_progress {
                    let current: Option<f64> = conn.query_row(
                        "SELECT MAX(updated_at) FROM progress WHERE manga_id = ?1",
                        [&rec.id],
                        |row| row.get(0),
                    ).map_err(|e| e.to_string())?;
                    current != previous
                } else {
                    false
                };
                let reading_state_changed = if maintenance && current == Some(revision) && !progress_changed {
                    let previous = previous_manga.as_ref().expect("maintenance requires a saved title");
                    let current = crate::db::get_manga(&conn, &rec.id)
                        .map_err(|e| e.to_string())?
                        .map(manga_record_to_previous_dto);
                    current.is_none_or(|current| {
                        current.last_chapter != previous.last_chapter ||
                            current.chapters.len() != previous.chapters.len() ||
                            current.chapters.iter().zip(&previous.chapters).any(|(now, old)|
                                now.name != old.name || now.read != old.read ||
                                now.position != old.position || now.bookmarks != old.bookmarks
                            )
                    })
                } else {
                    false
                };
                if current != Some(revision) || progress_changed || reading_state_changed {
                    return Err("The saved title changed during indexing. Retry to preserve the latest changes.".into());
                }
            } else if !add_separately && conn.query_row(
                "SELECT 1 FROM manga WHERE local_path = ?1 LIMIT 1",
                [&rec.local_path],
                |_| Ok(()),
            ).optional().map_err(|e| e.to_string())?.is_some() {
                return Err("The folder was imported by another job. Refresh the preview before retrying.".into());
            }
            if rec.slug.is_none() {
                let mut stmt = conn
                    .prepare_cached("SELECT 1 FROM manga WHERE slug = ?1 AND id != ?2 LIMIT 1")
                    .map_err(|e| e.to_string())?;
                for attempt in 1.. {
                    let candidate = if attempt == 1 {
                        base_slug.clone()
                    } else {
                        format!("{base_slug}-{attempt}")
                    };
                    if matches!(
                        candidate.as_str(),
                        "read" | "assets" | "api" | "bookmarks" | "index.html"
                    ) {
                        continue;
                    }
                    let taken = stmt
                        .query_row(rusqlite::params![candidate, rec.id], |_| Ok(()))
                        .optional()
                        .map_err(|e| e.to_string())?
                        .is_some();
                    if !taken {
                        rec.slug = Some(candidate);
                        break;
                    }
                }
            }
            let mut save = || -> crate::db::DbResult<()> {
                let tx = conn.transaction()?;
                crate::db::insert_or_replace_manga(&tx, &rec)?;
                tx.execute("UPDATE manga SET image_count = ?1 WHERE id = ?2",
                    rusqlite::params![total_scanned, rec.id])?;
                tx.commit()?;
                Ok(())
            };
            save().map_err(|e| format!("Failed to save indexed manga to database: {e}"))?;
            drop(conn);
            crate::storage::invalidate_storage_cache(&app_for_commit);
            if warm_count == 0 || maintenance {
                let _ = app_for_commit.emit("manga-import-saved", &rec.id);
            }
        }

        if let Some(ref cover_file) = cover_abs {
            with_background_io(|| {
                let _ = crate::commands::image::generate_thumbnail_direct(
                    &app_for_commit,
                    cover_file,
                    &rec.id,
                );
            });
        }

        Ok(rec.slug.unwrap_or(base_slug))
    })
    .await
    .map_err(|e| format!("Commit task join error: {e}"))??;

    Ok(Some(TitleDto {
        id: manga_id,
        title: title_name,
        slug,
        local_path: root_path.to_string_lossy().to_string(),
        last_chapter,
        added_at,
        updated_at: now,
        revision,
        sort: sort_mode,
        chapter_count,
        page_count,
        has_pending_dimensions: has_pending,
        chapters: final_chapters,
        cover_path: final_cover_path,
        issues: traversal_issues,
        reused: reused_count,
    }))
}
