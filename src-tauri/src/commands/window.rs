use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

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
