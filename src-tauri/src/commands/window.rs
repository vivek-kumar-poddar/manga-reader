use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use tauri::window::{ProgressBarState, ProgressBarStatus};
use tauri::{AppHandle, Manager, WebviewWindow};

/// JavaScript initialization script injected into the webview to lock visual zoom,
/// prevent accidental drag-and-drop navigation away from index.html, route
/// external HTTP/HTTPS links to the system's default browser, and signal frontend readiness.
pub const INIT_SCRIPT: &str = include_str!("../../scripts/init.js");

#[tauri::command(async)]
pub fn show_main_window(window: WebviewWindow) -> Result<(), String> {
    window.show().map_err(|e| e.to_string())?;
    let _ = window.set_focus();
    Ok(())
}

pub fn apply_progress_bar(window: &WebviewWindow, progress: f64) {
    let state = if progress < 0.0 {
        ProgressBarState {
            progress: None,
            status: Some(ProgressBarStatus::None),
        }
    } else if progress > 1.0 {
        ProgressBarState {
            progress: None,
            status: Some(ProgressBarStatus::Indeterminate),
        }
    } else {
        let percent = (progress * 100.0).round().clamp(0.0, 100.0) as u64;
        ProgressBarState {
            progress: Some(percent),
            status: Some(ProgressBarStatus::Normal),
        }
    };

    let _ = window.set_progress_bar(state);
}

static IMPORT_PROGRESS: Mutex<BTreeMap<u64, f64>> = Mutex::new(BTreeMap::new());
static NEXT_IMPORT: AtomicU64 = AtomicU64::new(0);

#[derive(Default)]
pub(crate) struct ImportProgressThrottle {
    last: Mutex<Option<(Instant, String)>>,
}

impl ImportProgressThrottle {
    pub(crate) fn should_emit(&self, phase: &str, boundary: bool) -> Result<bool, ()> {
        self.should_emit_at(phase, boundary, Instant::now())
    }

    fn should_emit_at(&self, phase: &str, boundary: bool, now: Instant) -> Result<bool, ()> {
        const INTERVAL: Duration = Duration::from_millis(80);
        let mut last = self.last.lock().map_err(|_| ())?;
        if let Some((previous, previous_phase)) = last.as_mut() {
            if !boundary && previous_phase == phase && now.duration_since(*previous) < INTERVAL {
                return Ok(false);
            }
            *previous = now;
            if previous_phase != phase {
                previous_phase.clear();
                previous_phase.push_str(phase);
            }
        } else {
            *last = Some((now, phase.to_owned()));
        }
        Ok(true)
    }
}

/// Each discovery or import owns one taskbar contribution until its command finishes.
pub struct ImportProgress {
    window: Option<WebviewWindow>,
    id: u64,
}

impl ImportProgress {
    pub fn start(app: &AppHandle) -> Self {
        let progress = Self {
            window: app.get_webview_window("main"),
            id: NEXT_IMPORT.fetch_add(1, Ordering::Relaxed),
        };
        progress.update(2.0);
        progress
    }

    pub fn update(&self, progress: f64) {
        self.change(Some(progress));
    }

    pub(crate) fn update_counts(&self, done: usize, total: usize) {
        self.update(import_fraction(done, total));
    }

    fn change(&self, progress: Option<f64>) {
        let (Some(window), Ok(mut active)) = (&self.window, IMPORT_PROGRESS.lock()) else {
            return;
        };
        let previous = combined_progress(&active);
        if let Some(progress) = progress {
            active.insert(self.id, progress);
        } else {
            active.remove(&self.id);
        }
        let current = combined_progress(&active);
        if previous != current {
            apply_progress_bar(window, current);
        }
    }
}

fn import_fraction(done: usize, total: usize) -> f64 {
    if total == 0 {
        2.0
    } else {
        (done as f64 / total as f64).clamp(0.0, 1.0)
    }
}

impl Drop for ImportProgress {
    fn drop(&mut self) {
        self.change(None);
    }
}

fn combined_progress(active: &BTreeMap<u64, f64>) -> f64 {
    if active.is_empty() {
        -1.0
    } else if active.values().any(|progress| *progress > 1.0) {
        2.0
    } else {
        let mean = active.values().sum::<f64>() / active.len() as f64;
        (mean * 100.0).round() / 100.0
    }
}

#[tauri::command(async)]
pub fn set_progress_bar(window: WebviewWindow, progress: f64) -> Result<(), String> {
    apply_progress_bar(&window, progress);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_import_progress_throttle_and_counts() {
        let throttle = ImportProgressThrottle::default();
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        assert!(throttle.should_emit_at("discover", false, at(0)).unwrap());
        assert!(!throttle.should_emit_at("discover", false, at(79)).unwrap());
        assert!(throttle.should_emit_at("discover", false, at(80)).unwrap());
        assert!(throttle.should_emit_at("index", false, at(81)).unwrap());
        assert!(throttle.should_emit_at("index", true, at(82)).unwrap());
        assert!(!throttle.should_emit_at("index", false, at(83)).unwrap());
        assert_eq!(import_fraction(0, 0), 2.0);
        assert_eq!(import_fraction(1, 4), 0.25);
        assert_eq!(import_fraction(7, 4), 1.0);
    }
}
