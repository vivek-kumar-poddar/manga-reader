fn main() {
    let target = std::env::var("TARGET").unwrap_or_default();
    let windows_attributes = if target.contains("windows-gnu") {
        // On Windows GNU, omit tauri_build's manifest from bin-only resource.lib so manifest.o
        // can supply a single manifest for both bin targets and lib unit-test binaries.
        tauri_build::WindowsAttributes::new_without_app_manifest()
    } else {
        tauri_build::WindowsAttributes::new().app_manifest(include_str!("manifest.xml"))
    };

    let attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(&[
            "select_folder",
            "stage_comic_archive",
            "read_opds_resource",
            "stage_opds_book",
            "read_file",
            "get_image_dimensions",
            "cancel_scan",
            "natural_sort_paths",
            "discover_library",
            "resolve_manga_path",
            "check_access",
            "check_library_access",
            "set_progress_bar",
            "show_main_window",
            "save_thumbnail",
            "read_thumbnail",
            "get_thumbnail_url",
            "delete_thumbnail",
            "clear_thumbnails",
            "generate_image_variant",
            "record_opened_root",
            "is_library_migrated",
            "import_legacy_library",
            "sqlite_list_library",
            "sqlite_get_library_view",
            "sqlite_get_manga",
            "sqlite_get_manga_details",
            "sqlite_open_reader",
            "sqlite_save_manga",
            "sqlite_update_page_dimensions",
            "sqlite_save_progress",
            "sqlite_add_bookmark",
            "sqlite_remove_bookmark",
            "sqlite_set_bookmark_note",
            "sqlite_get_bookmarked_manga_ids",
            "get_bookmark_cards",
            "sqlite_delete_manga",
            "sqlite_clear_library",
            "sqlite_reset_progress",
            "sqlite_toggle_manga_bookmark",
            "sqlite_mark_all_chapters",
            "sqlite_get_settings",
            "sqlite_save_settings",
            "validate_library_backup",
            "export_library_backup",
            "restore_library_backup",
            "repo_delete_manga",
            "repo_clear_library",
            "repo_migrate_legacy_library",
            "storage_list_library",
            "storage_get_bookmarked_manga_ids",
            "storage_check_access",
            "storage_read_manga_page",
            "storage_get_settings",
            "storage_save_settings",
            "index_title",
            "prepare_chapter",
            "schedule_background",
            "stop_background",
            "stop_all_background",
            "resume_background",
            "plan_desktop_import",
            "run_desktop_import",
            "discover_desktop_source",
            "discard_desktop_discovery",
            "get_storage_stats",
            "save_file_dialog",
            "export_backup_to_file",
            "import_backup_from_file",
            "record_diagnostic",
            "get_diagnostics",
            "compute_offsets",
            "get_window_range",
            "sort_library_entries",
        ]))
        .windows_attributes(windows_attributes);
    tauri_build::try_build(attributes).expect("failed to run tauri-build");

    // On Windows GNU, pass the specs file to prevent GCC from linking a conflicting default manifest
    // and compile manifest.rc into manifest.o so both bin and lib test targets receive Common Controls v6.
    if target.contains("windows-gnu") {
        let manifest_dir = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
        let specs_path = manifest_dir.join("no-default-manifest.specs");
        if specs_path.exists() {
            println!(
                "cargo:rustc-link-arg=-specs={}",
                specs_path.display().to_string().replace('\\', "/")
            );
        }

        let rc_path = manifest_dir.join("manifest.rc");
        if rc_path.exists() {
            println!("cargo:rerun-if-changed={}", rc_path.display());
            println!(
                "cargo:rerun-if-changed={}",
                manifest_dir.join("manifest.xml").display()
            );

            let out_dir = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap());
            let out_o = out_dir.join("manifest.o");
            let status = std::process::Command::new("windres")
                .current_dir(&manifest_dir)
                .arg("-i")
                .arg(&rc_path)
                .arg("-o")
                .arg(&out_o)
                .status()
                .expect("Failed to execute windres to compile manifest.rc");

            assert!(
                status.success(),
                "windres failed to compile manifest.rc into manifest.o"
            );

            println!(
                "cargo:rustc-link-arg={}",
                out_o.display().to_string().replace('\\', "/")
            );
        }
    }

    // Ensure WebView2Loader.dll is copied into <profile>/deps/ so cargo test finds it on Windows GNU.
    // Resolve profile directory dynamically from OUT_DIR ancestors to support custom target dirs and triples.
    if let Ok(out_dir_str) = std::env::var("OUT_DIR") {
        let out_dir = std::path::PathBuf::from(out_dir_str);
        if let Some(profile_dir) = out_dir.ancestors().nth(3) {
            let src_dll = profile_dir.join("WebView2Loader.dll");
            let deps_dir = profile_dir.join("deps");
            if src_dll.exists() {
                let _ = std::fs::create_dir_all(&deps_dir);
                let _ = std::fs::copy(&src_dll, deps_dir.join("WebView2Loader.dll"));
            }
        }
    }
}
