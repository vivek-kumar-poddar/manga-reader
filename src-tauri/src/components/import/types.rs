use serde::{Deserialize, Serialize};

use crate::indexing::ScanIssue;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChapterPreviewDto {
    pub name: String,
    pub page_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedDesktopTitleDto {
    pub title: String,
    pub local_path: String,
    pub candidate_count: usize,
    pub chapters: Vec<ChapterPreviewDto>,
    pub cover_path: Option<String>,
    pub target_id: Option<String>,
    pub target_title: Option<String>,
    pub sort: String,
    pub duplicate_folder: bool,
    pub content_mismatch: bool,
    pub title_mismatch: bool,
    pub issues: Vec<ScanIssue>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopImportPlanResponse {
    pub root_path: String,
    pub plans: Vec<PlannedDesktopTitleDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopImportPlanInput {
    #[serde(default)]
    pub add_separately: bool,
    pub local_path: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub target_id: Option<String>,
    #[serde(default)]
    pub sort: Option<String>,
    #[serde(default)]
    pub pre_issues: Vec<ScanIssue>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedTitleSummaryDto {
    pub id: String,
    pub title: String,
    pub slug: String,
    pub local_path: String,
    pub updated_at: f64,
    pub chapter_count: usize,
    pub page_count: usize,
    pub reused: usize,
    pub has_pending_dimensions: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BatchImportRetryPlanDto {
    pub plan_index: usize,
    pub target_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BatchImportReportDto {
    pub titles: Vec<ImportedTitleSummaryDto>,
    pub count: usize,
    pub reused: usize,
    pub issues: Vec<ScanIssue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report_rid: Option<tauri::ResourceId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issue_count: Option<usize>,
    pub retry_plans: Vec<BatchImportRetryPlanDto>,
    pub cancelled: bool,
}
