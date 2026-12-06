use std::collections::{HashMap, HashSet, VecDeque};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Manager};

use crate::commands::fs::AllowedRoots;

use super::chapter_prep::prepare_chapter_core;
use super::types::{
    ActiveJobPriority, ActiveMangaEntry, BackgroundJob, MAX_QUEUED_JOBS, PoppedBackgroundJob,
};

#[derive(Default)]
pub struct BackgroundQueueState {
    queue: Mutex<VecDeque<BackgroundJob>>,
    cancelled: Mutex<HashMap<String, Arc<AtomicBool>>>,
    running: AtomicBool,
    active_manga: Mutex<Option<ActiveMangaEntry>>,
}

impl BackgroundQueueState {
    pub fn stop(&self, id: &str) {
        if let Ok(mut q) = self.queue.lock() {
            q.retain(|item| item.manga_id != id);
        }
        if let Ok(mut active) = self.active_manga.lock() {
            if let Some((ref cur_id, _)) = *active {
                if cur_id == id {
                    *active = None;
                }
            }
        }
        if let Ok(mut c) = self.cancelled.lock() {
            if let Some(flag) = c.remove(id) {
                flag.store(true, Ordering::Relaxed);
            }
        }
    }

    pub fn stop_all(&self) {
        if let Ok(mut q) = self.queue.lock() {
            q.clear();
        }
        if let Ok(mut active) = self.active_manga.lock() {
            *active = None;
        }
        if let Ok(mut c) = self.cancelled.lock() {
            for (_, flag) in c.drain() {
                flag.store(true, Ordering::Relaxed);
            }
        }
    }

    pub fn enqueue(&self, id: String, priority_chapter: Option<usize>) -> bool {
        // If this manga is currently running, update its active priority chapter directly!
        if let Ok(active) = self.active_manga.lock() {
            if let Some((ref cur_id, ref prio_arc)) = *active {
                if cur_id == &id {
                    if let Some(prio) = priority_chapter {
                        if let Ok(mut p) = prio_arc.lock() {
                            *p = Some(prio);
                        }
                    }
                    return true;
                }
            }
        }

        let mut q = match self.queue.lock() {
            Ok(g) => g,
            Err(_) => return false,
        };
        let mut c = match self.cancelled.lock() {
            Ok(g) => g,
            Err(_) => return false,
        };

        let already_in_q = q.iter().position(|j| j.manga_id == id);
        if let Some(pos) = already_in_q {
            if let Some(prio) = priority_chapter {
                q.remove(pos);
                q.push_front(BackgroundJob {
                    manga_id: id,
                    priority_chapter: Some(prio),
                });
            }
            return true;
        }

        if c.len() >= MAX_QUEUED_JOBS {
            return false;
        }

        c.entry(id.clone())
            .or_insert_with(|| Arc::new(AtomicBool::new(false)));

        let job = BackgroundJob {
            manga_id: id,
            priority_chapter,
        };
        if priority_chapter.is_some() {
            q.push_front(job);
        } else {
            q.push_back(job);
        }
        true
    }

    fn pop_next(&self) -> Option<PoppedBackgroundJob> {
        let mut q = self.queue.lock().ok()?;
        let job = q.pop_front()?;
        let c = self.cancelled.lock().ok()?;
        let flag = c.get(&job.manga_id)?.clone();
        let prio_arc = Arc::new(Mutex::new(job.priority_chapter));
        if let Ok(mut active) = self.active_manga.lock() {
            *active = Some((job.manga_id.clone(), prio_arc.clone()));
        }
        Some((job.manga_id, flag, prio_arc))
    }

    fn finish_job(&self, id: &str, flag: &Arc<AtomicBool>) {
        if let Ok(mut active) = self.active_manga.lock() {
            if let Some((ref cur_id, _)) = *active {
                if cur_id == id {
                    *active = None;
                }
            }
        }
        if let Ok(mut c) = self.cancelled.lock() {
            if let Some(existing) = c.get(id) {
                if Arc::ptr_eq(existing, flag) {
                    c.remove(id);
                }
            }
        }
    }

    fn has_pending(&self) -> bool {
        self.queue.lock().map(|q| !q.is_empty()).unwrap_or(false)
    }
}

/// Computes chapter processing order. If priority `ci` is given, it alternates +1/-1
/// outward for 10 chapters around `ci`, and then completes the remaining chapters of the manga.
pub fn compute_chapter_index_order(chapter_count: usize, priority: Option<usize>) -> Vec<usize> {
    if chapter_count == 0 {
        return Vec::new();
    }
    let mut order = Vec::with_capacity(chapter_count);
    let mut visited = vec![false; chapter_count];

    if let Some(ci) = priority.filter(|&c| c < chapter_count) {
        order.push(ci);
        visited[ci] = true;

        for step in 1..=10 {
            if ci + step < chapter_count && !visited[ci + step] {
                order.push(ci + step);
                visited[ci + step] = true;
            }
            if ci >= step && !visited[ci - step] {
                order.push(ci - step);
                visited[ci - step] = true;
            }
        }
    }

    for (i, is_visited) in visited.iter_mut().enumerate() {
        if !*is_visited {
            order.push(i);
            *is_visited = true;
        }
    }

    order
}

pub(crate) fn spawn_background_drain(app: AppHandle) {
    let bg_state = match app.try_state::<BackgroundQueueState>() {
        Some(s) => s,
        None => return,
    };

    if bg_state
        .running
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let next_job = {
                let state = app_clone.state::<BackgroundQueueState>();
                state.pop_next()
            };

            let (manga_id, cancel_flag, prio_arc) = match next_job {
                Some(job) => job,
                None => break,
            };

            process_background_manga(&app_clone, &manga_id, &cancel_flag, prio_arc).await;

            {
                let state = app_clone.state::<BackgroundQueueState>();
                state.finish_job(&manga_id, &cancel_flag);
            }
        }

        let has_more = {
            let state = app_clone.state::<BackgroundQueueState>();
            state.running.store(false, Ordering::SeqCst);
            state.has_pending()
        };

        if has_more {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            spawn_background_drain(app_clone);
        }
    });
}

async fn process_background_manga(
    app: &AppHandle,
    manga_id: &str,
    cancel_flag: &Arc<AtomicBool>,
    active_prio: ActiveJobPriority,
) {
    let db_state = match app.try_state::<crate::db::DbState>() {
        Some(s) => s,
        None => return,
    };

    let id_str = manga_id.to_string();
    let initial = match db_state
        .read(move |conn| crate::db::get_manga(conn, &id_str))
        .await
    {
        Ok(Some(m)) => m,
        _ => return,
    };

    let chapter_count = initial.chapters.len();
    if chapter_count == 0 {
        return;
    }

    let mut completed_chapters: HashSet<usize> = HashSet::with_capacity(chapter_count);

    loop {
        if cancel_flag.load(Ordering::Relaxed) {
            break;
        }

        let current_prio = active_prio.lock().ok().and_then(|p| *p);
        let order = compute_chapter_index_order(chapter_count, current_prio);

        let mut processed_any = false;
        let mut prio_changed = false;

        for ch_idx in order {
            if cancel_flag.load(Ordering::Relaxed) {
                break;
            }

            if let Ok(p) = active_prio.lock() {
                if *p != current_prio {
                    prio_changed = true;
                    break;
                }
            }

            if completed_chapters.contains(&ch_idx) {
                continue;
            }

            tokio::time::sleep(std::time::Duration::from_millis(30)).await;
            if cancel_flag.load(Ordering::Relaxed) {
                break;
            }

            let id_check = manga_id.to_string();
            let stored = match db_state
                .read(move |conn| crate::db::get_manga(conn, &id_check))
                .await
            {
                Ok(Some(m)) => m,
                _ => return,
            };

            let has_pending = stored
                .chapters
                .get(ch_idx)
                .map(|c| {
                    c.pages.iter().any(|p| {
                        p.dimensions_pending.unwrap_or(false) || p.width == 0 || p.height == 0
                    })
                })
                .unwrap_or(false);

            if !has_pending {
                completed_chapters.insert(ch_idx);
                continue;
            }

            let local_path_str = match stored.local_path.as_ref() {
                Some(lp) if !lp.trim().is_empty() => lp.trim().to_string(),
                _ => return,
            };

            let root_path = match dunce::canonicalize(Path::new(&local_path_str)) {
                Ok(p) if p.is_dir() => p,
                _ => return,
            };

            let allowed = app.state::<AllowedRoots>();
            if !allowed.is_allowed(&root_path) {
                return;
            }

            let _ =
                prepare_chapter_core(app, manga_id, ch_idx, None, None, Some(cancel_flag.clone()))
                    .await;

            completed_chapters.insert(ch_idx);
            processed_any = true;
        }

        if cancel_flag.load(Ordering::Relaxed) {
            break;
        }

        if prio_changed {
            continue;
        }

        if !processed_any || completed_chapters.len() >= chapter_count {
            break;
        }
    }
}

pub fn enqueue_and_spawn_background(
    app: &AppHandle,
    manga_id: &str,
    priority_chapter: Option<usize>,
) -> bool {
    let trimmed = manga_id.trim().to_string();
    if trimmed.is_empty() {
        return false;
    }
    let bg_state = app.state::<BackgroundQueueState>();
    let enqueued = bg_state.enqueue(trimmed, priority_chapter);
    if enqueued {
        spawn_background_drain(app.clone());
    }
    enqueued
}
