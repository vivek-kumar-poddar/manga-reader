use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

use crate::commands::diagnostics::{DiagnosticInput, DiagnosticsState};
use crate::commands::fs::{ScanHandle, ScanManager};
use crate::commands::window::ImportProgress;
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

async fn run_import_plan(
    app: &AppHandle,
    plan: &DesktopImportPlanInput,
    handle: Option<&ScanHandle>,
    on_progress: &(dyn Fn(ScanProgress) -> Result<(), ()> + Send + Sync),
) -> Result<TitleDto, String> {
    let taskbar = ImportProgress::start(app);
    let plan_title = display_plan_title(plan);
    let confirmed_title = plan
        .title
        .as_deref()
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .map(str::to_owned);
    let opts = IndexOptions {
        add_separately: plan.add_separately,
        hard_refresh: None,
        sort: plan.sort.clone(),
        previous: None,
        target_id: plan.target_id.clone(),
        warm_chapters: plan.target_id.is_none().then_some(0),
        job_id: None,
        title: confirmed_title,
    };
    let last_emit = Mutex::new(None::<(Instant, String)>);
    let progress_cb = |mut progress: ScanProgress| -> Result<(), ()> {
        progress.title.clone_from(&plan_title);
        {
            let mut last = last_emit.lock().map_err(|_| ())?;
            let now = Instant::now();
            let at_end = progress.total > 0 && progress.done >= progress.total;
            if !at_end
                && last.as_ref().is_some_and(|(time, phase)| {
                    *phase == progress.phase && now.duration_since(*time) < PROGRESS_THROTTLE
                })
            {
                return Ok(());
            }
            *last = Some((now, progress.phase.clone()));
        }
        let fraction = if progress.total > 0 {
            (progress.done as f64 / progress.total as f64).clamp(0.0, 1.0)
        } else {
            2.0
        };
        taskbar.update(fraction);
        on_progress(progress)
    };
    let external_cancel = handle.map(|handle| (&handle.flag, &handle.receiver));
    let indexed = index_title_core(
        app,
        &plan.local_path,
        Some(opts),
        &progress_cb,
        external_cancel,
    )
    .await?;
    if indexed.has_pending_dimensions {
        enqueue_and_spawn_background(app, &indexed.id, None);
    }
    Ok(indexed)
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
        mgr: &'a ScanManager,
        job_id: Option<&'a str>,
    }
    impl<'a> Drop for BatchGuard<'a> {
        fn drop(&mut self) {
            if let Some(id) = self.job_id {
                self.mgr.unregister(id);
            }
        }
    }
    let _guard = BatchGuard {
        mgr: &scan_mgr,
        job_id: job_id.as_deref(),
    };

    let mut report = BatchImportReportDto {
        titles: Vec::with_capacity(plans.len()),
        count: 0,
        reused: 0,
        issues: Vec::new(),
        issue_count: None,
        report_rid: None,
        retry_plans: Vec::new(),
        cancelled: false,
    };

    let handle = owned_handle.as_ref();
    let cancelled = || {
        handle.is_some_and(|h| {
            h.flag.load(std::sync::atomic::Ordering::Relaxed) || *h.receiver.borrow()
        })
    };
    let mut remaining = plans.iter().enumerate();
    while let Some((first_index, first_plan)) = remaining.next() {
        if cancelled() {
            report.cancelled = true;
            break;
        }
        let first = run_import_plan(app, first_plan, handle, on_progress);
        let second = async {
            let (index, plan) = remaining.next()?;
            let result = run_import_plan(app, plan, handle, on_progress).await;
            Some((index, plan, result))
        };
        let (first, second) = tokio::join!(first, second);
        for (plan_index, plan, result) in
            [(first_index, first_plan, first)].into_iter().chain(second)
        {
            match result {
                Ok(dto) => aggregate_plan_success(&mut report, plan_index, plan, &dto),
                Err(error) if cancelled() || is_cancellation_error(&error) => {
                    report.cancelled = true;
                }
                Err(error) => {
                    if let Some(diag_state) = app.try_state::<DiagnosticsState>() {
                        diag_state.record(DiagnosticInput {
                            operation: "import".to_string(),
                            level: "error".to_string(),
                            message: error.clone(),
                            code: None,
                            safe_identifier: Some(display_plan_title(plan)),
                            retryable: Some(true),
                            duration_ms: None,
                        });
                    }
                    record_plan_failure(&mut report, plan_index, plan, error);
                }
            }
        }
        if report.cancelled {
            break;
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
