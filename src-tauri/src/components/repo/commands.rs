use super::lifecycle::{clear_library_with_assets, delete_manga_with_assets};
use super::migration::{RawLegacyMigrationInput, migrate_legacy_library};
use crate::db::{DbResult, DbState};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn repo_delete_manga(
    app: AppHandle,
    state: State<'_, DbState>,
    id: String,
) -> DbResult<()> {
    delete_manga_with_assets(&app, &state, id).await
}

#[tauri::command]
pub async fn repo_clear_library(app: AppHandle, state: State<'_, DbState>) -> DbResult<()> {
    clear_library_with_assets(&app, &state).await
}

#[tauri::command]
pub async fn repo_migrate_legacy_library(
    state: State<'_, DbState>,
    payload: RawLegacyMigrationInput,
) -> DbResult<bool> {
    migrate_legacy_library(&state, payload).await
}
