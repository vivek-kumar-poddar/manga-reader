use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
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
use crate::indexing::ScanProgress;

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
    let app_for_root = app.clone();
    let root = tauri::async_runtime::spawn_blocking(move || {
        let raw_path = Path::new(root_path.trim());
        if !raw_path.is_dir() {
            return Err(FsError::NotFound(format!(
                "Folder does not exist: {root_path}"
            )));
        }
        let root = dunce::canonicalize(raw_path).unwrap_or_else(|_| raw_path.to_path_buf());
        if !app_for_root.state::<AllowedRoots>().is_allowed(&root) {
            return Err(FsError::PathNotAllowed(format!(
                "Path '{}' is not under an allowed library root",
                root.display()
            )));
        }
        Ok(root)
    })
    .await
    .map_err(|e| FsError::Io(e.to_string()))??;

    let discovery_state = app.try_state::<DiscoveryState>();
    let snapshot = discovery_state
        .as_ref()
        .and_then(|state| state.get_for_path(&root));
    let candidates = if let Some(snapshot) = snapshot.filter(|snapshot| {
        snapshot
            .candidates
            .iter()
            .any(|page| Path::new(&page.absolute_path).starts_with(&root))
    }) {
        snapshot.candidates
    } else {
        let scan_root = root.clone();
        let candidates = Arc::new(
            tauri::async_runtime::spawn_blocking(move || scan_candidates_metadata_only(&scan_root))
                .await
                .map_err(|e| FsError::Io(e.to_string()))?,
        );
        if let Some(state) = discovery_state {
            state.store_shared(root.clone(), Arc::clone(&candidates));
        }
        candidates
    };

    let db_state = app.state::<DbState>();
    let overrides = target_overrides.unwrap_or_default();
    let root_for_db = root.clone();

    db_state
        .read_isolated(move |conn| {
            build_import_plans(
                &root_for_db,
                candidates
                    .iter()
                    .filter(|page| Path::new(&page.absolute_path).starts_with(&root_for_db)),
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
    webview: tauri::Webview,
    plans: Vec<DesktopImportPlanInput>,
    job_id: Option<String>,
    compact_report: Option<bool>,
    on_progress: tauri::ipc::Channel<ScanProgress>,
) -> Result<BatchImportReportDto, String> {
    let mut report = run_desktop_import_core(&app, plans, job_id, &|prog| {
        on_progress.send(prog).map_err(|_| ())
    })
    .await?;
    const PREVIEW_LIMIT: usize = 100;
    if compact_report == Some(true) && !report.cancelled && report.issues.len() > PREVIEW_LIMIT {
        let preview = report.issues[..PREVIEW_LIMIT].to_vec();
        let full_report = std::mem::replace(&mut report.issues, preview);
        report.issue_count = Some(full_report.len());
        report.report_rid = Some(
            webview
                .resources_table()
                .add(super::ImportReport(full_report)),
        );
    }
    Ok(report)
}
