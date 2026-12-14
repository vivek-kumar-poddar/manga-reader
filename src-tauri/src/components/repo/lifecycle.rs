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

pub(crate) async fn delete_manga_entry(
    app: &AppHandle,
    db: &DbState,
    id: String,
    remove_assets: bool,
) -> DbResult<()> {
    let id_db = id.clone();
    db.write(move |conn| delete_manga(conn, &id_db)).await?;

    if remove_assets {
        let app = app.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            crate::commands::cache::delete_thumbnail_files_sync(&app, &id);
        })
        .await;
    }
    invalidate_library_caches(app);
    Ok(())
}

pub(crate) async fn clear_library_entries(
    app: &AppHandle,
    db: &DbState,
    remove_assets: bool,
) -> DbResult<()> {
    db.write(clear_library).await?;

    if remove_assets {
        let app = app.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            let _ = crate::commands::cache::clear_thumbnail_dirs_sync(&app);
            crate::commands::fs::archive::clear_managed_archives(&app);
        })
        .await;
    }
    invalidate_library_caches(app);
    crate::commands::fs::clear_discovery_cache(app);
    crate::commands::fs::clear_allowed_roots(app);
    Ok(())
}

fn invalidate_library_caches(app: &AppHandle) {
    crate::storage::invalidate_storage_cache(app);
    crate::storage::invalidate_access_cache(app);
}
