use super::backup::{export_backup_json, restore_backup_tx};
use super::error::{DbError, DbResult};
use super::models::{
    BookmarkCardsQuery, BookmarkCardsResult, BookmarkedIdsResponse, LegacyBackupPayload,
    LibraryViewDto, MangaDetailsDto, MangaRecord, OpenReaderRequest, OpenReaderResponse,
    PageDimensionUpdate, PositionRecord, SaveMangaResult, SummaryRecord,
};
use super::queries::{
    add_bookmark, build_library_view_data, clear_library, delete_manga, finalize_library_view,
    get_bookmarked_ids, get_manga, get_manga_details, get_settings, list_library,
    mark_all_chapters, prepare_reader_manga, query_bookmark_cards, remove_bookmark, reset_progress,
    save_progress, save_settings, toggle_manga_bookmark, update_page_dimensions,
};
use super::schema::{import_legacy_library_tx, is_migrated};
use super::state::DbState;
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub async fn is_library_migrated(state: State<'_, DbState>) -> DbResult<bool> {
    state.read(is_migrated).await
}

#[tauri::command]
pub async fn import_legacy_library(
    app: AppHandle,
    state: State<'_, DbState>,
    payload: LegacyBackupPayload,
) -> DbResult<bool> {
    let ok = state
        .write(move |conn| import_legacy_library_tx(conn, &payload).map(|_| true))
        .await?;
    crate::storage::invalidate_storage_cache(&app);
    Ok(ok)
}

#[tauri::command]
pub async fn sqlite_list_library(state: State<'_, DbState>) -> DbResult<Vec<SummaryRecord>> {
    state.read(list_library).await
}

#[tauri::command]
pub async fn sqlite_get_library_view(
    app: AppHandle,
    state: State<'_, DbState>,
    shelf_sort: Option<String>,
) -> DbResult<LibraryViewDto> {
    let (sorted_ids, manga_bookmarked_ids, access_entries) = state
        .read(move |conn| build_library_view_data(conn, shelf_sort.as_deref()))
        .await?;

    let app_clone = app.clone();
    let inaccessible_ids = tauri::async_runtime::spawn_blocking(move || {
        if let Some(allowed) = app_clone.try_state::<crate::commands::fs::AllowedRoots>() {
            crate::commands::fs::find_inaccessible_manga_ids(&access_entries, &allowed)
        } else {
            Vec::new()
        }
    })
    .await
    .map_err(|e| DbError::Task(format!("Access check task failed: {e}")))?;

    Ok(finalize_library_view(
        sorted_ids,
        manga_bookmarked_ids,
        inaccessible_ids,
    ))
}

#[tauri::command]
pub async fn sqlite_get_manga(
    state: State<'_, DbState>,
    id: String,
) -> DbResult<Option<MangaRecord>> {
    state.read(move |conn| get_manga(conn, &id)).await
}

#[tauri::command]
pub async fn sqlite_get_manga_details(
    state: State<'_, DbState>,
    id: String,
) -> DbResult<Option<MangaDetailsDto>> {
    state.read(move |conn| get_manga_details(conn, &id)).await
}

#[tauri::command]
pub async fn sqlite_open_reader(
    app: AppHandle,
    state: State<'_, DbState>,
    request: OpenReaderRequest,
) -> DbResult<Option<OpenReaderResponse>> {
    let Some((manga, chapter_index, chapter_manifest)) = state
        .read(move |conn| {
            if request.chapter_scoped {
                super::reader_session::prepare_reader_session(conn, &request).map(|result| {
                    result.map(|(manga, index, manifest)| (manga, index, Some(manifest)))
                })
            } else {
                prepare_reader_manga(conn, &request)
                    .map(|result| result.map(|(manga, index)| (manga, index, None)))
            }
        })
        .await?
    else {
        return Ok(None);
    };

    let local_path = manga.local_path.clone();
    let app_clone = app.clone();
    let accessible = tauri::async_runtime::spawn_blocking(move || {
        if let Some(allowed) = app_clone.try_state::<crate::commands::fs::AllowedRoots>() {
            crate::commands::fs::is_path_accessible(local_path.as_deref(), &allowed)
        } else {
            false
        }
    })
    .await
    .map_err(|e| DbError::Task(format!("Access check task failed: {e}")))?;

    Ok(Some(OpenReaderResponse {
        manga,
        chapter_index,
        accessible,
        chapter_manifest,
    }))
}

#[tauri::command]
pub async fn sqlite_save_manga(
    app: AppHandle,
    state: State<'_, DbState>,
    manga: MangaRecord,
) -> DbResult<SaveMangaResult> {
    let res = state
        .write(move |conn| crate::repo::save_manga_checked(conn, &manga))
        .await?;
    crate::storage::invalidate_storage_cache(&app);
    crate::storage::invalidate_access_cache(&app);
    Ok(res)
}

#[tauri::command]
pub async fn sqlite_update_page_dimensions(
    state: State<'_, DbState>,
    manga_id: String,
    chapter_index: usize,
    updates: Vec<PageDimensionUpdate>,
) -> DbResult<usize> {
    state
        .write(move |conn| update_page_dimensions(conn, &manga_id, chapter_index, &updates))
        .await
}

#[tauri::command]
pub async fn sqlite_save_progress(
    app: AppHandle,
    state: State<'_, DbState>,
    manga_id: String,
    chapter_index: usize,
    position: PositionRecord,
    read: bool,
    bookmarks: Option<Vec<PositionRecord>>,
    update_last: bool,
    expected_revision: Option<u64>,
    expected_updated_at: Option<f64>,
) -> DbResult<String> {
    if let Some(ref bms) = bookmarks {
        crate::repo::validate_bookmarks_limit(bms.len())?;
    }
    let res = state
        .write(move |conn| {
            save_progress(
                conn,
                &manga_id,
                chapter_index,
                &position,
                read,
                bookmarks.as_deref(),
                update_last,
                expected_revision,
                expected_updated_at,
            )
        })
        .await?;
    if res == "saved" {
        crate::storage::invalidate_storage_cache(&app);
    }
    Ok(res)
}

#[tauri::command]
pub async fn sqlite_add_bookmark(
    app: AppHandle,
    state: State<'_, DbState>,
    manga_id: String,
    chapter_name: String,
    position: PositionRecord,
) -> DbResult<Vec<PositionRecord>> {
    let res = state
        .write(move |conn| add_bookmark(conn, &manga_id, &chapter_name, &position))
        .await?;
    crate::storage::invalidate_storage_bookmarks(&app);
    Ok(res)
}

#[tauri::command]
pub async fn sqlite_remove_bookmark(
    app: AppHandle,
    state: State<'_, DbState>,
    manga_id: String,
    chapter_name: String,
    position: PositionRecord,
) -> DbResult<Vec<PositionRecord>> {
    let res = state
        .write(move |conn| remove_bookmark(conn, &manga_id, &chapter_name, &position))
        .await?;
    crate::storage::invalidate_storage_bookmarks(&app);
    Ok(res)
}

#[tauri::command]
pub async fn sqlite_get_bookmarked_manga_ids(
    state: State<'_, DbState>,
) -> DbResult<BookmarkedIdsResponse> {
    state.read(get_bookmarked_ids).await
}

#[tauri::command]
pub async fn get_bookmark_cards(
    state: State<'_, DbState>,
    query: BookmarkCardsQuery,
) -> DbResult<BookmarkCardsResult> {
    state
        .read(move |conn| query_bookmark_cards(conn, &query))
        .await
}

#[tauri::command]
pub async fn sqlite_delete_manga(
    app: AppHandle,
    state: State<'_, DbState>,
    id: String,
) -> DbResult<()> {
    state.write(move |conn| delete_manga(conn, &id)).await?;
    crate::storage::invalidate_storage_cache(&app);
    crate::storage::invalidate_access_cache(&app);
    Ok(())
}

#[tauri::command]
pub async fn sqlite_clear_library(app: AppHandle, state: State<'_, DbState>) -> DbResult<()> {
    state.write(clear_library).await?;
    crate::storage::invalidate_storage_cache(&app);
    crate::storage::invalidate_access_cache(&app);
    crate::commands::fs::clear_discovery_cache(&app);
    crate::commands::fs::clear_allowed_roots(&app);
    Ok(())
}

#[tauri::command]
pub async fn sqlite_reset_progress(app: AppHandle, state: State<'_, DbState>) -> DbResult<()> {
    state.write(reset_progress).await?;
    crate::storage::invalidate_storage_cache(&app);
    Ok(())
}

#[tauri::command]
pub async fn sqlite_toggle_manga_bookmark(
    app: AppHandle,
    state: State<'_, DbState>,
    manga_id: String,
) -> DbResult<bool> {
    let res = state
        .write(move |conn| toggle_manga_bookmark(conn, &manga_id))
        .await?;
    crate::storage::invalidate_storage_bookmarks(&app);
    Ok(res)
}

#[tauri::command]
pub async fn sqlite_mark_all_chapters(
    app: AppHandle,
    state: State<'_, DbState>,
    manga_id: String,
    read: bool,
) -> DbResult<()> {
    state
        .write(move |conn| mark_all_chapters(conn, &manga_id, read))
        .await?;
    crate::storage::invalidate_storage_cache(&app);
    Ok(())
}

#[tauri::command]
pub async fn sqlite_get_settings(state: State<'_, DbState>) -> DbResult<Option<serde_json::Value>> {
    let raw = state.read(|conn| get_settings(conn, "global")).await?;
    Ok(raw.map(|val| {
        let parsed: crate::validation::ValidatedSettings =
            serde_json::from_value(val).unwrap_or_default();
        crate::validation::normalize_settings(&parsed)
    }))
}

#[tauri::command]
pub async fn sqlite_save_settings(
    state: State<'_, DbState>,
    settings: serde_json::Value,
) -> DbResult<()> {
    let parsed: crate::validation::ValidatedSettings =
        serde_json::from_value(settings).unwrap_or_default();
    let normalized = crate::validation::normalize_settings(&parsed);
    state
        .write(move |conn| save_settings(conn, "global", &normalized))
        .await
}

#[tauri::command]
pub async fn validate_library_backup(
    backup_json: String,
) -> DbResult<crate::validation::BackupPayload> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::validation::validate_backup_json(&backup_json)
    })
    .await
    .map_err(|e| DbError::Task(format!("Validation task failed: {e}")))?
    .map_err(DbError::Validation)
}

#[tauri::command]
pub async fn export_library_backup(state: State<'_, DbState>) -> DbResult<String> {
    state.read(export_backup_json).await
}

#[tauri::command]
pub async fn restore_library_backup(
    app: AppHandle,
    state: State<'_, DbState>,
    backup_json: String,
) -> DbResult<serde_json::Value> {
    let payload = tauri::async_runtime::spawn_blocking(move || {
        crate::validation::validate_backup_json(&backup_json)
    })
    .await
    .map_err(|e| DbError::Task(format!("Validation task failed: {e}")))?
    .map_err(DbError::Validation)?;

    let res = state
        .write(move |conn| restore_backup_tx(conn, &payload))
        .await?;
    crate::storage::invalidate_storage_cache(&app);
    crate::storage::invalidate_access_cache(&app);
    crate::commands::fs::clear_discovery_cache(&app);
    Ok(res)
}
