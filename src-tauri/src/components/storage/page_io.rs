use crate::commands::fs::{FsError, read_verified_image_bytes, resolve_manga_path_buf};
use crate::validation::validate_relative_path;
use tauri::AppHandle;

pub fn validate_page_relative_path(relative_path: &str) -> Result<String, FsError> {
    validate_relative_path(relative_path).map_err(FsError::PathNotAllowed)
}

pub async fn read_manga_page_bytes(
    app: &AppHandle,
    manga_id: Option<String>,
    relative_path: &str,
    local_path: Option<String>,
) -> Result<Vec<u8>, FsError> {
    let clean_rel = validate_page_relative_path(relative_path)?;
    let resolved = resolve_manga_path_buf(app, manga_id, &clean_rel, local_path).await?;
    read_verified_image_bytes(app, &resolved).await
}
