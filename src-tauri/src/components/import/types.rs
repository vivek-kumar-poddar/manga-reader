use serde::{Deserialize, Serialize};

use crate::commands::indexing::ScanIssue;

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
    pub target_id: Option<String>,
    pub target_title: Option<String>,
    pub sort: String,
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
