use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

use crate::commands::diagnostics::{DiagnosticInput, DiagnosticsState};
use crate::commands::fs::ScanManager;
use crate::commands::window::apply_progress_bar;
use crate::indexing::{
    IndexOptions, ScanIssue, ScanProgress, TitleDto, enqueue_and_spawn_background, index_title_core,
};

use super::types::{
    BatchImportReportDto, BatchImportRetryPlanDto, DesktopImportPlanInput, ImportedTitleSummaryDto,
};

const PROGRESS_THROTTLE: Duration = Duration::from_millis(80);

pub fn display_plan_title(plan: &DesktopImportPlanInput) -> String {
    if let Some(ref t) = plan.title {
        let trimmed = t.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    std::path::Path::new(plan.local_path.trim())
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| plan.local_path.clone())
}

pub fn prefix_issue_path(title: &str, path: &str) -> String {
    if title.is_empty() {
        path.to_string()
    } else if path.is_empty() {
        title.to_string()
    } else {
        format!("{title}/{path}")
    }
}

pub fn title_dto_to_summary(
    dto: &TitleDto,
    confirmed_title: Option<&str>,
) -> ImportedTitleSummaryDto {
    let title = confirmed_title
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| dto.title.clone());

    ImportedTitleSummaryDto {
        id: dto.id.clone(),
        title,
        slug: dto.slug.clone(),
        local_path: dto.local_path.clone(),
        updated_at: dto.updated_at,
        chapter_count: dto.chapter_count,
        page_count: dto.page_count,
        reused: dto.reused,
        has_pending_dimensions: dto.has_pending_dimensions,
    }
}

pub fn aggregate_plan_success(
    report: &mut BatchImportReportDto,
    plan_index: usize,
    plan: &DesktopImportPlanInput,
    dto: &TitleDto,
) {
    let confirmed = plan
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let summary = title_dto_to_summary(dto, confirmed);
    let label = summary.title.clone();

    report.count += 1;
    report.reused += dto.reused;
    report.titles.push(summary);

    let mut has_issues = false;
    for issue in &plan.pre_issues {
        has_issues = true;
        report.issues.push(ScanIssue {
            path: prefix_issue_path(&label, &issue.path),
            reason: issue.reason.clone(),
        });
    }
    for issue in &dto.issues {
        has_issues = true;
        report.issues.push(ScanIssue {
            path: prefix_issue_path(&label, &issue.path),
            reason: issue.reason.clone(),
        });
    }

    if has_issues {
        report.retry_plans.push(BatchImportRetryPlanDto {
            plan_index,
            target_id: Some(dto.id.clone()),
        });
    }
}

pub fn record_plan_failure(
    report: &mut BatchImportReportDto,
    plan_index: usize,
    plan: &DesktopImportPlanInput,
    error_message: String,
) {
    let label = display_plan_title(plan);
    report.issues.push(ScanIssue {
        path: label,
        reason: error_message,
    });
    report.retry_plans.push(BatchImportRetryPlanDto {
        plan_index,
        target_id: plan.target_id.clone(),
    });
}

fn is_cancellation_error(msg: &str) -> bool {
    msg.contains("Indexing cancelled")
}

fn set_main_progress(app: &AppHandle, progress: f64) {
    if let Some(window) = app.get_webview_window("main") {
        apply_progress_bar(&window, progress);
    }
}

pub async fn run_desktop_import_core(
    app: &AppHandle,
    plans: Vec<DesktopImportPlanInput>,
    job_id: Option<String>,
    on_progress: &(dyn Fn(ScanProgress) -> Result<(), ()> + Send + Sync),
) -> Result<BatchImportReportDto, String> {
    let scan_mgr = app.state::<ScanManager>();
    let owned_handle = job_id.as_deref().map(|id| scan_mgr.register(id));

    struct BatchGuard<'a> {
        app: &'a AppHandle,
        mgr: &'a ScanManager,
        job_id: Option<&'a str>,
    }
    impl<'a> Drop for BatchGuard<'a> {
        fn drop(&mut self) {
            if let Some(id) = self.job_id {
                self.mgr.unregister(id);
            }
            set_main_progress(self.app, -1.0);
        }
    }
    let _guard = BatchGuard {
        app,
        mgr: &scan_mgr,
        job_id: job_id.as_deref(),
    };

    set_main_progress(app, 2.0);

    let mut report = BatchImportReportDto {
        titles: Vec::with_capacity(plans.len()),
        count: 0,
        reused: 0,
        issues: Vec::new(),
        retry_plans: Vec::new(),
        cancelled: false,
    };

    let last_emit = Mutex::new(None::<(Instant, String)>);

    for (plan_index, plan) in plans.iter().enumerate() {
        if let Some(ref h) = owned_handle {
            if h.flag.load(std::sync::atomic::Ordering::Relaxed) || *h.receiver.borrow() {
                report.cancelled = true;
                break;
            }
        }

        let plan_title = display_plan_title(plan);
        let confirmed_title = plan
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let _ = on_progress(ScanProgress {
            phase: "index".to_string(),
            done: 0,
            total: 0,
            title: plan_title.clone(),
        });
        set_main_progress(app, 2.0);

        let opts = IndexOptions {
            sort: plan.sort.clone(),
            previous: None,
            target_id: plan.target_id.clone(),
            warm_chapters: None,
            job_id: None,
            title: confirmed_title.clone(),
        };

        let progress_cb = |mut prog: ScanProgress| -> Result<(), ()> {
            if let Some(ref t) = confirmed_title {
                prog.title = t.clone();
            }

            let should_emit = {
                let mut state = last_emit.lock().unwrap();
                let now = Instant::now();
                let phase_changed = state
                    .as_ref()
                    .map(|(_, prev_phase)| prev_phase != &prog.phase)
                    .unwrap_or(true);
                let elapsed = state
                    .as_ref()
                    .map(|(t, _)| now.duration_since(*t) >= PROGRESS_THROTTLE)
                    .unwrap_or(true);
                let at_end = prog.total > 0 && prog.done >= prog.total;
                if phase_changed || elapsed || at_end {
                    *state = Some((now, prog.phase.clone()));
                    true
                } else {
                    false
                }
            };

            if should_emit {
                let taskbar_val = if prog.total > 0 {
                    (prog.done as f64 / prog.total as f64).clamp(0.0, 1.0)
                } else {
                    2.0
                };
                set_main_progress(app, taskbar_val);
                on_progress(prog)?;
            }
            Ok(())
        };

        let ext_cancel = owned_handle.as_ref().map(|h| (&h.flag, &h.receiver));
        match index_title_core(app, &plan.local_path, Some(opts), &progress_cb, ext_cancel).await {
            Ok(dto) => {
                if dto.has_pending_dimensions {
                    enqueue_and_spawn_background(app, &dto.id, None);
                }
                aggregate_plan_success(&mut report, plan_index, plan, &dto);
            }
            Err(err_msg) => {
                let aborted_flag = owned_handle
                    .as_ref()
                    .map(|h| h.flag.load(std::sync::atomic::Ordering::Relaxed))
                    .unwrap_or(false);
                if aborted_flag || is_cancellation_error(&err_msg) {
                    report.cancelled = true;
                    break;
                }

                if let Some(diag_state) = app.try_state::<DiagnosticsState>() {
                    diag_state.record(DiagnosticInput {
                        operation: "import".to_string(),
                        level: "error".to_string(),
                        message: err_msg.clone(),
                        code: None,
                        safe_identifier: Some(plan_title.clone()),
                        retryable: Some(true),
                        duration_ms: None,
                    });
                }
                record_plan_failure(&mut report, plan_index, plan, err_msg);
            }
        }
    }

    if report.cancelled || report.retry_plans.is_empty() {
        if let Some(discovery) = app.try_state::<crate::commands::fs::DiscoveryState>() {
            for plan in &plans {
                discovery.remove_for_path(std::path::Path::new(plan.local_path.trim()));
            }
        }
    }

    Ok(report)
}
