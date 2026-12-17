use serde::{Deserialize, Serialize};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct IndexOptions {
    pub sort: Option<String>,
    pub hard_refresh: Option<bool>,
    #[serde(skip)]
    pub add_separately: bool,
    pub previous: Option<PreviousMangaDto>,
    pub target_id: Option<String>,
    pub warm_chapters: Option<usize>,
    pub job_id: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviousMangaDto {
    pub id: String,
    pub title: String,
    pub slug: Option<String>,
    pub last_chapter: Option<usize>,
    pub added_at: Option<f64>,
    pub revision: Option<u64>,
    pub chapters: Vec<PreviousChapterDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviousChapterDto {
    pub name: String,
    pub read: Option<bool>,
    pub position: Option<PositionDto>,
    pub bookmarks: Option<Vec<PositionDto>>,
    pub pages: Vec<PreviousPageDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviousPageDto {
    pub name: String,
    pub path: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub size: Option<u64>,
    pub modified: Option<f64>,
    pub dimensions_pending: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PositionDto {
    pub page: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fraction: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manga_bookmark: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

impl From<crate::db::PositionRecord> for PositionDto {
    fn from(p: crate::db::PositionRecord) -> Self {
        Self {
            page: p.page as usize,
            path: p.path,
            fraction: Some(p.fraction),
            manga_bookmark: p.manga_bookmark,
            timestamp: p.timestamp,
            note: p.note,
        }
    }
}

impl From<PositionDto> for crate::db::PositionRecord {
    fn from(p: PositionDto) -> Self {
        Self {
            page: p.page as u32,
            path: p.path,
            fraction: p.fraction.unwrap_or(0.0),
            manga_bookmark: p.manga_bookmark,
            timestamp: p.timestamp,
            note: p.note,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageDto {
    pub name: String,
    pub path: String,
    pub width: u32,
    pub height: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified: Option<f64>,
    pub dimensions_pending: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterDto {
    pub name: String,
    pub pages: Vec<PageDto>,
    pub read: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<PositionDto>,
    pub bookmarks: Vec<PositionDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ScanIssue {
    pub path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub phase: String,
    pub done: usize,
    pub total: usize,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleDto {
    pub id: String,
    pub title: String,
    pub slug: String,
    pub local_path: String,
    pub last_chapter: usize,
    pub added_at: f64,
    pub updated_at: f64,
    pub revision: u64,
    pub sort: String,
    #[serde(default)]
    pub chapter_count: usize,
    #[serde(default)]
    pub page_count: usize,
    #[serde(default)]
    pub has_pending_dimensions: bool,
    pub chapters: Vec<ChapterDto>,
    pub cover_path: Option<String>,
    pub issues: Vec<ScanIssue>,
    pub reused: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareChapterDto {
    pub pages: Vec<PageDto>,
    pub updated: bool,
    pub updated_at: f64,
    pub revision: u64,
    pub issues: Vec<ScanIssue>,
}

pub const MAX_QUEUED_JOBS: usize = 64;

#[derive(Debug, Clone)]
pub struct BackgroundJob {
    pub manga_id: String,
    pub priority_chapter: Option<usize>,
}

pub type ActiveJobPriority = Arc<Mutex<Option<usize>>>;
pub type ActiveMangaEntry = (String, ActiveJobPriority);
pub type PoppedBackgroundJob = (String, Arc<AtomicBool>, ActiveJobPriority);
