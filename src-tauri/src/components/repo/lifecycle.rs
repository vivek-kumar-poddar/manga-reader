use super::limits::validate_manga_limits;
use crate::db::{
    DbResult, DbState, MangaRecord, SaveMangaResult, clear_library, delete_manga,
    save_manga_allocated,
};
use rusqlite::Connection;
use tauri::AppHandle;

pub fn save_manga_checked(conn: &mut Connection, manga: &MangaRecord) -> DbResult<SaveMangaResult> {
    validate_manga_limits(manga)?;
    save_manga_allocated(conn, manga)
}

pub async fn delete_manga_with_assets(app: &AppHandle, db: &DbState, id: String) -> DbResult<()> {
    let id_db = id.clone();
    db.write(move |conn| delete_manga(conn, &id_db)).await?;

    let app_clone = app.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        crate::commands::cache::delete_thumbnail_files_sync(&app_clone, &id);
    })
    .await;
    Ok(())
}

pub async fn clear_library_with_assets(app: &AppHandle, db: &DbState) -> DbResult<()> {
    db.write(clear_library).await?;

    let app_clone = app.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let _ = crate::commands::cache::clear_thumbnail_dirs_sync(&app_clone);
    })
    .await;
    Ok(())
}
