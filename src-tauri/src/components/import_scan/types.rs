use serde::{Deserialize, Serialize};

use crate::import::ChapterPreviewDto;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSourceDiscoveryDto {
    pub title: String,
    pub local_path: String,
    pub candidate_count: usize,
    pub chapters: Vec<ChapterPreviewDto>,
}
