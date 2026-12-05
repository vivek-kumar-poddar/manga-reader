use super::access_cache::AccessCacheState;
use super::cache::StorageCacheState;
use super::page_io::read_manga_page_bytes;
use crate::commands::fs::{AllowedRoots, FsError, is_path_accessible};
use crate::db::{
    BookmarkedIdsResponse, DbResult, DbState, SummaryRecord, get_bookmarked_ids, get_settings,
    list_library, save_settings,
};
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub async fn storage_list_library(
    cache: State<'_, StorageCacheState>,
    db: State<'_, DbState>,
) -> DbResult<Vec<SummaryRecord>> {
    if let Some(cached) = cache.get_summaries() {
        return Ok(cached);
    }
    let gen_before = cache.generation();
    let entries = db.read(list_library).await?;
    cache.set_summaries_if_gen(gen_before, entries.clone());
    Ok(entries)
}

#[tauri::command]
pub async fn storage_get_bookmarked_manga_ids(
    cache: State<'_, StorageCacheState>,
    db: State<'_, DbState>,
) -> DbResult<BookmarkedIdsResponse> {
    if let Some(cached) = cache.get_bookmarks() {
        return Ok(cached);
    }
    let gen_before = cache.generation();
    let ids = db.read(get_bookmarked_ids).await?;
    cache.set_bookmarks_if_gen(gen_before, ids.clone());
    Ok(ids)
}

#[tauri::command]
pub async fn storage_check_access(
    app: AppHandle,
    access_cache: State<'_, AccessCacheState>,
    manga_id: Option<String>,
    local_path: Option<String>,
    force: Option<bool>,
) -> Result<bool, FsError> {
    let cache_key = AccessCacheState::make_key(manga_id.as_deref(), local_path.as_deref());
    if !force.unwrap_or(false) {
        if let Some(ref key) = cache_key {
            if let Some(granted) = access_cache.get(key) {
                return Ok(granted);
            }
        }
    }

    let resolved_path = match local_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(p) => Some(p.to_string()),
        None => match manga_id {
            Some(ref id) => {
                if let Some(db) = app.try_state::<DbState>() {
                    db.get_local_path(id).await
                } else {
                    None
                }
            }
            None => None,
        },
    };

    let app_clone = app.clone();
    let granted = tauri::async_runtime::spawn_blocking(move || {
        let allowed = app_clone.state::<AllowedRoots>();
        is_path_accessible(resolved_path.as_deref(), &allowed)
    })
    .await
    .map_err(|e| FsError::Io(format!("Access check task join error: {e}")))?;

    if let Some(key) = cache_key {
        access_cache.set(key, granted);
    }
    Ok(granted)
}

#[tauri::command]
pub async fn storage_read_manga_page(
    app: AppHandle,
    manga_id: Option<String>,
    relative_path: String,
    local_path: Option<String>,
) -> Result<tauri::ipc::Response, FsError> {
    let bytes = read_manga_page_bytes(&app, manga_id, &relative_path, local_path).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn storage_get_settings(db: State<'_, DbState>) -> DbResult<Option<serde_json::Value>> {
    let raw = db.read(|conn| get_settings(conn, "global")).await?;
    Ok(raw.map(|val| {
        let parsed: crate::validation::ValidatedSettings =
            serde_json::from_value(val).unwrap_or_default();
        crate::validation::normalize_settings(&parsed)
    }))
}

#[tauri::command]
pub async fn storage_save_settings(
    db: State<'_, DbState>,
    settings: serde_json::Value,
) -> DbResult<serde_json::Value> {
    let parsed: crate::validation::ValidatedSettings =
        serde_json::from_value(settings).unwrap_or_default();
    let normalized = crate::validation::normalize_settings(&parsed);
    let to_store = normalized.clone();
    db.write(move |conn| save_settings(conn, "global", &to_store))
        .await?;
    Ok(normalized)
}
