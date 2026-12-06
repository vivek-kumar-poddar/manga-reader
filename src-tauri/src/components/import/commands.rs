use std::collections::HashMap;
use std::path::Path;
use std::time::UNIX_EPOCH;

use tauri::{AppHandle, Manager};

use crate::commands::fs::{
    AllowedRoots, DiscoveredPage, DiscoveryState, FsError, MAX_DEPTH, MAX_SCAN_FILES,
    is_ignored_directory, is_image_file,
};
use crate::db::DbState;

use super::planner::build_import_plans;
use super::runner::run_desktop_import_core;
use super::types::{BatchImportReportDto, DesktopImportPlanInput, DesktopImportPlanResponse};
use crate::commands::indexing::ScanProgress;

fn scan_candidates_metadata_only(root: &Path) -> Vec<DiscoveredPage> {
    let mut candidates = Vec::new();
    let walker = walkdir::WalkDir::new(root)
        .max_depth(MAX_DEPTH)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            if e.file_type().is_dir() {
                return !is_ignored_directory(e.path());
            }
            true
        });

    for entry in walker.flatten() {
        if candidates.len() >= MAX_SCAN_FILES {
            break;
        }
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        if !is_image_file(path) {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let rel_path = match path.strip_prefix(root) {
            Ok(p) => p.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as f64)
            .unwrap_or(0.0);
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| rel_path.clone());

        candidates.push(DiscoveredPage {
            name,
            relative_path: rel_path,
            absolute_path: path.to_string_lossy().to_string(),
            width: None,
            height: None,
            size: meta.len(),
            modified,
        });
    }

    candidates
}

#[tauri::command]
pub async fn plan_desktop_import(
    app: AppHandle,
    root_path: String,
    split_collection: bool,
    target_id: Option<String>,
    target_overrides: Option<HashMap<String, Option<String>>>,
) -> Result<DesktopImportPlanResponse, FsError> {
    let raw_path = Path::new(root_path.trim());
    if !raw_path.exists() || !raw_path.is_dir() {
        return Err(FsError::NotFound(format!(
            "Folder does not exist: {root_path}"
        )));
    }

    let root = dunce::canonicalize(raw_path).unwrap_or_else(|_| raw_path.to_path_buf());
    let allowed = app.state::<AllowedRoots>();
    if !allowed.is_allowed(&root) {
        return Err(FsError::PathNotAllowed(format!(
            "Path '{}' is not under an allowed library root",
            root.display()
        )));
    }

    let mut candidates: Vec<DiscoveredPage> =
        if let Some(discovery_state) = app.try_state::<DiscoveryState>() {
            if let Some(snapshot) = discovery_state.get_for_path(&root) {
                snapshot
                    .candidates
                    .into_iter()
                    .filter(|c| Path::new(&c.absolute_path).starts_with(&root))
                    .collect()
            } else {
                Vec::new()
            }
        } else {
            Vec::new()
        };

    if candidates.is_empty() {
        let root_clone = root.clone();
        candidates = tauri::async_runtime::spawn_blocking(move || {
            scan_candidates_metadata_only(&root_clone)
        })
        .await
        .map_err(|e| FsError::Io(e.to_string()))?;

        if let Some(discovery_state) = app.try_state::<DiscoveryState>() {
            discovery_state.store(root.clone(), candidates.clone());
        }
    }

    let db_state = app.state::<DbState>();
    let overrides = target_overrides.unwrap_or_default();
    let root_for_db = root.clone();

    db_state
        .read(move |conn| {
            build_import_plans(
                &root_for_db,
                &candidates,
                split_collection,
                target_id.as_deref(),
                &overrides,
                conn,
            )
            .map_err(|e| crate::db::DbError::Sqlite(e.to_string()))
        })
        .await
        .map_err(|e| FsError::Io(e.to_string()))
}

#[tauri::command]
pub async fn run_desktop_import(
    app: AppHandle,
    plans: Vec<DesktopImportPlanInput>,
    job_id: Option<String>,
    on_progress: tauri::ipc::Channel<ScanProgress>,
) -> Result<BatchImportReportDto, String> {
    run_desktop_import_core(&app, plans, job_id, &|prog| {
        on_progress.send(prog).map_err(|_| ())
    })
    .await
}
