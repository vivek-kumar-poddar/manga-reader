use std::collections::HashMap;
use std::path::PathBuf;

use rusqlite::Connection;

use crate::commands::fs::DiscoveredPage;
use crate::db::{ChapterRecord, MangaRecord, PageRecord, init_db, save_manga};

use super::planner::build_import_plans;
use super::runner::{
    aggregate_plan_success, display_plan_title, prefix_issue_path, record_plan_failure,
};
use super::types::{BatchImportReportDto, DesktopImportPlanInput};
use crate::indexing::{ScanIssue, TitleDto};

fn setup_conn() -> Connection {
    let conn = Connection::open_in_memory().unwrap();
    init_db(&conn).unwrap();
    conn
}

fn page(rel: &str, root: &str, size: u64, modified: f64) -> DiscoveredPage {
    let name = rel.split('/').next_back().unwrap_or(rel).to_string();
    DiscoveredPage {
        name,
        relative_path: rel.to_string(),
        absolute_path: format!("{root}/{rel}"),
        width: Some(800),
        height: Some(1200),
        size,
        modified,
    }
}

#[test]
fn test_plan_single_title_with_duplicate_and_mismatch_detection() {
    let mut conn = setup_conn();
    let root = PathBuf::from("C:/Manga/OnePiece");
    let root_str = "C:/Manga/OnePiece";

    let existing = MangaRecord {
        id: "op-id".into(),
        slug: Some("one-piece".into()),
        title: "OnePiece".into(),
        local_path: Some(root_str.into()),
        last_chapter: 0,
        added_at: 100.0,
        updated_at: 200.0,
        revision: Some(2),
        sort: Some("reverse".into()),
        chapters: vec![ChapterRecord {
            id: Some("ch1".into()),
            name: "Ch 1".into(),
            pages: vec![
                PageRecord {
                    dimensions_pending: None,
                    name: "01.jpg".into(),
                    path: "Ch 1/01.jpg".into(),
                    width: 800,
                    height: 1200,
                    size: Some(1000),
                    modified: Some(5000.0),
                },
                PageRecord {
                    dimensions_pending: None,
                    name: "02.jpg".into(),
                    path: "Ch 1/02.jpg".into(),
                    width: 800,
                    height: 1200,
                    size: Some(2000),
                    modified: Some(6000.0),
                },
            ],
            read: false,
            position: None,
            bookmarks: None,
        }],
    };
    save_manga(&mut conn, &existing).unwrap();

    // Matching folder -> duplicate detected, no mismatch, preserves sort = "reverse"
    let matching = vec![
        page("cover.jpg", root_str, 500, 1000.0),
        page("Ch 1/01.jpg", root_str, 1000, 5000.0),
        page("Ch 1/02.jpg", root_str, 2000, 6000.0),
    ];
    let res = build_import_plans(&root, &matching, false, None, &HashMap::new(), &conn).unwrap();
    assert_eq!(res.plans.len(), 1);
    assert_eq!(res.plans[0].target_id.as_deref(), Some("op-id"));
    assert_eq!(res.plans[0].sort, "reverse");
    assert!(!res.plans[0].content_mismatch);
    assert!(!res.plans[0].title_mismatch);
    assert_eq!(res.plans[0].candidate_count, 3);
    assert!(res.plans[0].duplicate_folder);
    assert_eq!(res.plans[0].cover_path.as_deref(), Some("cover.jpg"));
    // Cover skipped in chapter previews when total > 1
    assert_eq!(res.plans[0].chapters.len(), 1);
    assert_eq!(res.plans[0].chapters[0].name, "Ch 1");
    assert_eq!(res.plans[0].chapters[0].page_count, 2);

    // Explicit override to "new" clears target_id and mismatch flags
    let mut overrides = HashMap::new();
    overrides.insert("0".to_string(), None);
    let res_new = build_import_plans(&root, &matching, false, None, &overrides, &conn).unwrap();
    assert_eq!(res_new.plans[0].target_id, None);
    assert_eq!(res_new.plans[0].sort, "natural");

    // Saved totals include covers, so adding one increases the image count.
    conn.execute("UPDATE manga SET image_count = 3 WHERE id = 'op-id'", [])
        .unwrap();
    let mut grown = matching.clone();
    grown.push(page("thumbnail.jpg", root_str, 500, 1000.0));
    let res = build_import_plans(&root, &grown, false, None, &HashMap::new(), &conn).unwrap();
    assert_eq!(res.plans[0].target_id.as_deref(), Some("op-id"));
    assert!(!res.plans[0].duplicate_folder);

    let other_root = PathBuf::from("C:/Other/OnePiece");
    let other = matching
        .iter()
        .map(|p| page(&p.relative_path, "C:/Other/OnePiece", p.size, p.modified))
        .collect::<Vec<_>>();
    let res = build_import_plans(
        &other_root,
        &other,
        false,
        Some("op-id"),
        &HashMap::new(),
        &conn,
    )
    .unwrap();
    assert!(!res.plans[0].duplicate_folder);

    // Different pages when explicitly targeting op-id -> flags contentMismatch
    let mismatched = vec![page("Ch 99/01.jpg", root_str, 999, 9999.0)];
    let res_mis = build_import_plans(
        &root,
        &mismatched,
        false,
        Some("op-id"),
        &HashMap::new(),
        &conn,
    )
    .unwrap();
    assert!(res_mis.plans[0].content_mismatch);
    assert!(!res_mis.plans[0].title_mismatch);
}

#[test]
fn test_plan_collection_split() {
    let conn = setup_conn();
    let root = PathBuf::from("C:/Manga/Collection");
    let root_str = "C:/Manga/Collection";

    let candidates = vec![
        page("Alpha/Ch 1/01.jpg", root_str, 100, 10.0),
        page("Alpha/Ch 2/01.jpg", root_str, 100, 10.0),
        page("Beta/01.jpg", root_str, 100, 10.0),
        page("loose.jpg", root_str, 100, 10.0),
    ];

    let res = build_import_plans(&root, &candidates, true, None, &HashMap::new(), &conn).unwrap();
    assert_eq!(res.plans.len(), 3);
    assert_eq!(res.plans[0].title, "Alpha");
    assert_eq!(res.plans[0].chapters.len(), 2);
    assert_eq!(res.plans[0].cover_path.as_deref(), Some("Ch 1/01.jpg"));
    assert_eq!(res.plans[1].title, "Beta");
    assert_eq!(res.plans[1].chapters[0].name, "Root pages");
    assert_eq!(res.plans[2].title, "Collection — root pages");
}

#[test]
fn test_batch_import_runner_aggregation_and_retry() {
    let mut report = BatchImportReportDto {
        titles: Vec::new(),
        count: 0,
        reused: 0,
        issues: Vec::new(),
        issue_count: None,
        report_rid: None,
        retry_plans: Vec::new(),
        cancelled: false,
    };

    let plan_ok = DesktopImportPlanInput {
        add_separately: false,
        local_path: "C:/Manga/Series A".into(),
        title: Some("  Custom Series A  ".into()),
        target_id: None,
        sort: Some("natural".into()),
        pre_issues: vec![ScanIssue {
            path: "corrupt.png".into(),
            reason: "Skipped unreadable file".into(),
        }],
    };
    let dto_ok = TitleDto {
        id: "id-a".into(),
        title: "Series A".into(),
        slug: "series-a".into(),
        local_path: "C:/Manga/Series A".into(),
        last_chapter: 0,
        added_at: 10.0,
        updated_at: 20.0,
        revision: 1,
        sort: "natural".into(),
        chapter_count: 3,
        page_count: 42,
        has_pending_dimensions: true,
        chapters: Vec::new(),
        cover_path: None,
        issues: vec![ScanIssue {
            path: "Ch 1/bad.jpg".into(),
            reason: "Invalid header".into(),
        }],
        reused: 12,
    };

    aggregate_plan_success(&mut report, 0, &plan_ok, &dto_ok);
    assert_eq!(report.count, 1);
    assert_eq!(report.reused, 12);
    assert_eq!(report.titles.len(), 1);
    assert_eq!(report.titles[0].title, "Custom Series A");
    assert_eq!(report.titles[0].chapter_count, 3);
    assert_eq!(report.titles[0].page_count, 42);
    assert!(report.titles[0].has_pending_dimensions);
    assert_eq!(report.issues.len(), 2);
    assert_eq!(report.issues[0].path, "Custom Series A/corrupt.png");
    assert_eq!(report.issues[1].path, "Custom Series A/Ch 1/bad.jpg");
    assert_eq!(report.retry_plans.len(), 1);
    assert_eq!(report.retry_plans[0].plan_index, 0);
    assert_eq!(report.retry_plans[0].target_id.as_deref(), Some("id-a"));

    let plan_fail = DesktopImportPlanInput {
        add_separately: false,
        local_path: "C:/Manga/Broken".into(),
        title: None,
        target_id: Some("old-id".into()),
        sort: None,
        pre_issues: Vec::new(),
    };
    assert_eq!(display_plan_title(&plan_fail), "Broken");
    assert_eq!(prefix_issue_path("Broken", "page.jpg"), "Broken/page.jpg");

    record_plan_failure(&mut report, 1, &plan_fail, "Folder missing".into());
    assert_eq!(report.count, 1);
    assert_eq!(report.issues.len(), 3);
    assert_eq!(report.issues[2].path, "Broken");
    assert_eq!(report.issues[2].reason, "Folder missing");
    assert_eq!(report.retry_plans.len(), 2);
    assert_eq!(report.retry_plans[1].plan_index, 1);
    assert_eq!(report.retry_plans[1].target_id.as_deref(), Some("old-id"));
}
