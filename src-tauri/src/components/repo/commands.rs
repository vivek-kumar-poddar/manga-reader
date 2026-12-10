use super::lifecycle::{clear_library_entries, delete_manga_entry};
use super::migration::{RawLegacyMigrationInput, migrate_legacy_library};
use crate::db::{DbResult, DbState};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn repo_delete_manga(
    app: AppHandle,
    state: State<'_, DbState>,
    id: String,
) -> DbResult<()> {
    delete_manga_entry(&app, &state, id, true).await
}

#[tauri::command]
pub async fn repo_clear_library(app: AppHandle, state: State<'_, DbState>) -> DbResult<()> {
    clear_library_entries(&app, &state, true).await
}

#[tauri::command]
pub async fn repo_migrate_legacy_library(
    app: AppHandle,
    state: State<'_, DbState>,
    payload: RawLegacyMigrationInput,
) -> DbResult<bool> {
    let ok = migrate_legacy_library(&state, payload).await?;
    crate::storage::invalidate_storage_cache(&app);
    crate::storage::invalidate_access_cache(&app);
    Ok(ok)
}
