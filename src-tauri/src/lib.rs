#![allow(clippy::collapsible_if)]
#![allow(clippy::too_many_arguments)]

pub mod commands;
#[path = "components/db-rs/mod.rs"]
pub mod db;
#[cfg(windows)]
mod desktop_titlebar;
#[path = "components/import/mod.rs"]
pub mod import;
#[path = "components/import_scan/mod.rs"]
pub mod import_scan;
#[path = "components/indexing/mod.rs"]
pub mod indexing;
pub mod migration;
#[path = "components/protocol/mod.rs"]
pub mod protocol;
#[path = "components/repo/mod.rs"]
pub mod repo;
#[path = "components/storage/mod.rs"]
pub mod storage;
mod time;
#[path = "components/validation/mod.rs"]
pub mod validation;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};

const MAX_BUFFERED_IMAGE_RESPONSES: usize = 2;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let image_requests =
        std::sync::Arc::new(tokio::sync::Semaphore::new(MAX_BUFFERED_IMAGE_RESPONSES));
    // Migrate any profile data from legacy identifier com.mangareader.desktop before WebView2 launches
    migration::migrate_legacy_data_if_needed();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .register_asynchronous_uri_scheme_protocol("mangaimg", move |ctx, req, responder| {
            let app_handle = ctx.app_handle().clone();
            let image_requests = image_requests.clone();
            tauri::async_runtime::spawn(async move {
                // Each full response can buffer up to MAX_FILE_READ_BYTES.
                let permit = image_requests.acquire_owned().await.expect("image limiter is never closed");
                tauri::async_runtime::spawn_blocking(move || {
                    let response = protocol::handle_mangaimg_request(&app_handle, req);
                    // Wry otherwise queues the buffer to the main thread after respond returns.
                    let _ = app_handle.run_on_main_thread(move || {
                        let _permit = permit;
                        responder.respond(response);
                    });
                });
            });
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            commands::fs::select_folder,
            commands::fs::archive::stage_comic_archive,
            commands::opds::read_opds_resource,
            commands::opds::stage_opds_book,
            commands::fs::read_file,
            commands::fs::get_image_dimensions,
            commands::fs::cancel_scan,
            commands::fs::natural_sort_paths,
            commands::fs::discover_library,
            commands::fs::resolve_manga_path,
            commands::fs::check_access,
            commands::fs::check_library_access,
            commands::window::set_progress_bar,
            commands::window::show_main_window,
            commands::cache::save_thumbnail,
            commands::cache::read_thumbnail,
            commands::cache::get_thumbnail_url,
            commands::cache::delete_thumbnail,
            commands::cache::clear_thumbnails,
            commands::cache::get_storage_stats,
            commands::cache::save_file_dialog,
            commands::cache::export_backup_to_file,
            commands::cache::import_backup_from_file,
            commands::image::generate_image_variant,
            commands::config::record_opened_root,
            db::is_library_migrated,
            db::import_legacy_library,
            db::sqlite_list_library,
            db::sqlite_get_library_view,
            db::sqlite_get_manga,
            db::sqlite_get_manga_details,
            db::sqlite_open_reader,
            db::sqlite_save_manga,
            db::sqlite_update_page_dimensions,
            db::sqlite_save_progress,
            db::sqlite_add_bookmark,
            db::sqlite_remove_bookmark,
            db::sqlite_set_bookmark_note,
            db::sqlite_get_bookmarked_manga_ids,
            db::get_bookmark_cards,
            db::sqlite_delete_manga,
            db::sqlite_clear_library,
            db::sqlite_reset_progress,
            db::sqlite_toggle_manga_bookmark,
            db::sqlite_mark_all_chapters,
            db::sqlite_get_settings,
            db::sqlite_save_settings,
            db::validate_library_backup,
            db::export_library_backup,
            db::restore_library_backup,
            repo::repo_delete_manga,
            repo::repo_clear_library,
            repo::repo_migrate_legacy_library,
            storage::storage_list_library,
            storage::storage_get_bookmarked_manga_ids,
            storage::storage_check_access,
            storage::storage_read_manga_page,
            storage::storage_get_settings,
            storage::storage_save_settings,
            indexing::index_title,
            indexing::prepare_chapter,
            indexing::schedule_background,
            indexing::stop_background,
            indexing::stop_all_background,
            indexing::resume_background,
            import::plan_desktop_import,
            import::run_desktop_import,
            import_scan::discover_desktop_source,
            import_scan::discard_desktop_discovery,
            commands::diagnostics::record_diagnostic,
            commands::diagnostics::get_diagnostics,
            commands::geometry::compute_offsets,
            commands::geometry::get_window_range,
            commands::sort::sort_library_entries,
        ])
        .on_window_event(|window, event| {
            match event {
                #[cfg(windows)]
                tauri::WindowEvent::ThemeChanged(theme) => {
                    if let Ok(hwnd) = window.hwnd() {
                        desktop_titlebar::apply_caption_theme(hwnd.0.cast(), *theme);
                    }
                }
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    let app = window.app_handle();
                    if let Some(config_state) = app.try_state::<commands::config::AppConfigState>() {
                        if config_state.should_hide_to_tray(true) {
                            api.prevent_close();
                            let _ = window.hide();
                        }
                    }
                }
                tauri::WindowEvent::Resized(_) => {
                    let app = window.app_handle();
                    if let Some(config_state) = app.try_state::<commands::config::AppConfigState>() {
                        if config_state.should_hide_to_tray(false) {
                            if let Ok(true) = window.is_minimized() {
                                let _ = window.hide();
                            }
                        }
                    }
                }
                tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) => {
                    let window = window.clone();
                    let paths = paths.clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        let app = window.app_handle();
                        if let Some(allowed) = app.try_state::<commands::fs::AllowedRoots>() {
                            for path in &paths {
                                if path.parent().is_some() {
                                    allowed.add_root(path.clone());
                                }
                            }
                            commands::fs::save_persisted_roots(app, &allowed);
                        }
                        storage::invalidate_access_cache(app);
                        let path_strings: Vec<String> =
                            paths.iter().map(|p| p.to_string_lossy().to_string()).collect();
                        let _ = window.emit("native-drag-drop", path_strings);
                    });
                }
                _ => {}
            }
        })
        .setup(|app| {
            let handle = app.handle();
            let initial_roots = commands::fs::init_allowed_roots(handle);
            let config_state = commands::config::AppConfigState::new(handle);
            app.manage(initial_roots);
            app.manage(commands::fs::ScanManager::default());
            app.manage(commands::fs::DiscoveryState::default());
            app.manage(config_state);
            app.manage(commands::diagnostics::DiagnosticsState::default());
            app.manage(storage::StorageCacheState::default());
            app.manage(storage::AccessCacheState::default());

            app.manage(indexing::BackgroundQueueState::default());

            // Initialize SQLite library database with dedicated reader and writer connections (WAL mode)
            let db_path = handle
                .path()
                .app_data_dir()
                .map_err(|e| format!("Failed to resolve app data dir: {e}"))?
                .join("library.db");
            if let Some(parent) = db_path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let writer_conn = rusqlite::Connection::open(&db_path)
                .map_err(|e| format!("Failed to open SQLite database for writing at {:?}: {e}", db_path))?;
            writer_conn
                .busy_timeout(std::time::Duration::from_millis(5000))
                .map_err(|e| format!("Failed to set writer busy timeout: {e}"))?;
            db::init_db(&writer_conn)
                .map_err(|e| format!("Failed to initialize SQLite schema: {e}"))?;

            let reader_conn = rusqlite::Connection::open_with_flags(
                &db_path,
                rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
            )
            .map_err(|e| format!("Failed to open SQLite database for reading at {:?}: {e}", db_path))?;
            reader_conn
                .busy_timeout(std::time::Duration::from_millis(5000))
                .map_err(|e| format!("Failed to set reader busy timeout: {e}"))?;
            reader_conn
                .execute_batch("PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA query_only = ON;")
                .map_err(|e| format!("Failed to configure reader connection: {e}"))?;

            app.manage(db::DbState::new(reader_conn, writer_conn));

            // System tray menu & icon
            let show_item = MenuItem::with_id(app, "show", "Show Manga Reader", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new().menu(&tray_menu).show_menu_on_left_click(false);
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _tray = tray_builder
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                })
                .build(app)?;

            app.handle().plugin(
                tauri_plugin_log::Builder::default()
                    .level(if cfg!(debug_assertions) {
                        log::LevelFilter::Info
                    } else {
                        log::LevelFilter::Warn
                    })
                    .build(),
            )?;

            let win_cfg = app
                .config()
                .app
                .windows
                .iter()
                .find(|w| w.label == "main")
                .ok_or_else(|| "main window config not found".to_string())?;

            let window = tauri::WebviewWindowBuilder::from_config(app, win_cfg)?
                .initialization_script(commands::window::INIT_SCRIPT)
                .build()?;

            #[cfg(windows)]
            desktop_titlebar::install(&window)?;

            // Fallback if the frontend's show_main_window command is delayed.
            let w_fallback = window.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(4000)).await;
                if let Ok(false) = w_fallback.is_visible() {
                    let _ = w_fallback.show();
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
