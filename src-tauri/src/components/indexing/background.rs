use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Manager};

use super::chapter_prep::prepare_chapter_core;
use super::types::{ActiveJobPriority, BackgroundJob, MAX_QUEUED_JOBS, PoppedBackgroundJob};

const MAX_ACTIVE_JOBS: usize = 2;

#[derive(Default)]
pub struct BackgroundQueueState(Mutex<BackgroundQueue>);

#[derive(Default)]
struct BackgroundQueue {
    pending: VecDeque<BackgroundJob>,
    active: HashMap<String, (Arc<AtomicBool>, ActiveJobPriority)>,
}

impl BackgroundQueueState {
    pub fn stop(&self, id: &str) {
        if let Ok(mut state) = self.0.lock() {
            state.pending.retain(|job| job.manga_id != id);
            if let Some((flag, _)) = state.active.get(id) {
                flag.store(true, Ordering::Relaxed);
            }
        }
    }

    pub fn stop_all(&self) {
        if let Ok(mut state) = self.0.lock() {
            state.pending.clear();
            for (flag, _) in state.active.values() {
                flag.store(true, Ordering::Relaxed);
            }
        }
    }

    pub fn enqueue(&self, id: String, priority_chapter: Option<usize>) -> bool {
        let Ok(mut state) = self.0.lock() else {
            return false;
        };
        if let Some((flag, priority)) = state.active.get(&id) {
            if !flag.load(Ordering::Relaxed) {
                if let Some(chapter) = priority_chapter {
                    if let Ok(mut current) = priority.lock() {
                        *current = Some(chapter);
                    }
                }
                return true;
            }
        }

        if let Some(index) = state.pending.iter().position(|job| job.manga_id == id) {
            if priority_chapter.is_none() {
                return true;
            }
            state.pending.remove(index);
        } else if state.pending.len() + state.active.len() >= MAX_QUEUED_JOBS {
            return false;
        }

        let job = BackgroundJob {
            manga_id: id,
            priority_chapter,
        };
        if priority_chapter.is_some() {
            state.pending.push_front(job);
        } else {
            state.pending.push_back(job);
        }
        true
    }

    fn pop_next(&self) -> Option<PoppedBackgroundJob> {
        let mut state = self.0.lock().ok()?;
        if state.active.len() >= MAX_ACTIVE_JOBS {
            return None;
        }
        let next = state
            .pending
            .iter()
            .position(|job| !state.active.contains_key(&job.manga_id))?;
        let job = state.pending.remove(next)?;
        let flag = Arc::new(AtomicBool::new(false));
        let priority = Arc::new(Mutex::new(job.priority_chapter));
        state
            .active
            .insert(job.manga_id.clone(), (flag.clone(), priority.clone()));
        Some((job.manga_id, flag, priority))
    }

    fn finish_job(&self, id: &str) {
        if let Ok(mut state) = self.0.lock() {
            state.active.remove(id);
        }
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
    let Some(state) = app.try_state::<BackgroundQueueState>() else {
        return;
    };
    while let Some((manga_id, cancel_flag, priority)) = state.pop_next() {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            // Observe task failure as well as normal completion so both free the slot.
            let worker_app = app.clone();
            let worker_id = manga_id.clone();
            let result = tauri::async_runtime::spawn(async move {
                process_background_manga(&worker_app, &worker_id, &cancel_flag, priority).await;
            })
            .await;
            if let Err(error) = result {
                log::warn!("Background indexing task failed: {error}");
            }
            app.state::<BackgroundQueueState>().finish_job(&manga_id);
            spawn_background_drain(app);
        });
    }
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
    let (local_path, chapter_count) = match db_state
        .read(move |conn| crate::db::get_manga_background_info(conn, &id_str))
        .await
    {
        Ok(Some(info)) => info,
        _ => return,
    };

    if chapter_count == 0
        || local_path
            .as_deref()
            .is_none_or(|path| path.trim().is_empty())
    {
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
            let has_pending = match db_state
                .read(move |conn| {
                    crate::db::chapter_has_pending_dimensions(conn, &id_check, ch_idx)
                })
                .await
            {
                Ok(pending) => pending,
                _ => return,
            };

            if !has_pending {
                completed_chapters.insert(ch_idx);
                continue;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_titles_run_independently_and_a_cancelled_title_restarts_after_cleanup() {
        let queue = BackgroundQueueState::default();
        assert!(queue.enqueue("a".into(), None));
        let (a, cancel_a, priority_a) = queue.pop_next().unwrap();
        assert!(queue.enqueue("b".into(), None));
        let (b, cancel_b, priority_b) = queue.pop_next().unwrap();
        assert_eq!((&*a, &*b), ("a", "b"));
        assert!(queue.enqueue("b".into(), Some(12)));
        assert_eq!(*priority_b.lock().unwrap(), Some(12));
        assert_eq!(*priority_a.lock().unwrap(), None);

        queue.stop(&a);
        assert!(cancel_a.load(Ordering::Relaxed));
        assert!(!cancel_b.load(Ordering::Relaxed));
        assert!(queue.enqueue("a".into(), Some(6)));
        assert!(queue.enqueue("c".into(), None));
        assert!(queue.pop_next().is_none());

        queue.finish_job(&b);
        let (c, cancel_c, _) = queue.pop_next().unwrap();
        assert_eq!(c, "c");
        queue.finish_job(&a);
        let (restarted, new_flag, priority) = queue.pop_next().unwrap();
        assert_eq!(restarted, a);
        assert!(!new_flag.load(Ordering::Relaxed));
        assert_eq!(*priority.lock().unwrap(), Some(6));

        queue.stop_all();
        assert!(new_flag.load(Ordering::Relaxed));
        assert!(cancel_c.load(Ordering::Relaxed));
        queue.finish_job(&restarted);
        queue.finish_job(&c);
        assert!(queue.pop_next().is_none());
    }
}
