use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const MAX_THUMBNAIL_BYTES: usize = 10 * 1024 * 1024; // 10 MiB safety cap

fn validate_thumbnail_size(len: u64) -> Result<(), String> {
    if len > MAX_THUMBNAIL_BYTES as u64 {
        return Err(format!(
            "Thumbnail exceeds maximum size of {MAX_THUMBNAIL_BYTES} bytes"
        ));
    }
    Ok(())
}

pub fn percent_decode(input: &str) -> String {
    let mut bytes = Vec::with_capacity(input.len());
    let mut chars = input.bytes();
    while let Some(b) = chars.next() {
        if b == b'%' {
            let h1 = chars.next();
            let h2 = chars.next();
            match (h1, h2) {
                (Some(c1), Some(c2)) => {
                    let hex_str = [c1, c2];
                    if let Ok(s) = std::str::from_utf8(&hex_str) {
                        if let Ok(val) = u8::from_str_radix(s, 16) {
                            bytes.push(val);
                            continue;
                        }
                    }
                    bytes.push(b'%');
                    bytes.push(c1);
                    bytes.push(c2);
                }
                (Some(c1), None) => {
                    bytes.push(b'%');
                    bytes.push(c1);
                }
                _ => {
                    bytes.push(b'%');
                }
            }
        } else {
            bytes.push(b);
        }
    }
    String::from_utf8(bytes).unwrap_or_else(|_| input.to_string())
}

/// Sanitizes thumbnail ID to prevent path traversal attacks, namespace collisions,
/// and Windows reserved device name collisions (e.g. CON, PRN, AUX, NUL).
/// Always hashes with an explicit "thumb_v1:" domain separator and "t_" prefix.
pub fn sanitize_id(id: &str) -> String {
    if id.is_empty() {
        return String::new();
    }
    let mut hasher = Sha256::new();
    hasher.update(b"thumb_v1:");
    hasher.update(id.as_bytes());
    format!("t_{:x}", hasher.finalize())
}

/// Generates a collision-resistant SHA-256 hash for variant cache keys with an explicit namespace.
pub fn hash_key(key: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"variant_v1:");
    hasher.update(key.as_bytes());
    format!("v_{:x}", hasher.finalize())
}

pub(crate) const THUMBNAIL_DIR: &str = "thumbnails";
pub(crate) const VARIANT_DIR: &str = "variants";

pub(crate) fn resolve_image_cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map_err(|e| format!("Failed to resolve cache dir: {e}"))
}

fn ensure_cache_subdir(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = resolve_image_cache_dir(app)?.join(name);
    if !dir.exists() {
        let _ = std::fs::create_dir_all(&dir);
    }
    Ok(dir)
}

pub(crate) fn normalize_thumbnail_size(size: u32) -> u32 {
    match size {
        768 | 1024 => size,
        _ => 512,
    }
}

pub(crate) fn thumbnail_filename(safe_id: &str, size: Option<u32>) -> String {
    match size {
        Some(size) => format!("{safe_id}_{size}.webp"),
        None => format!("{safe_id}.webp"),
    }
}

fn thumbnail_path(app: &AppHandle, id: &str, size: Option<u32>) -> Result<PathBuf, String> {
    if id.is_empty() {
        return Err("Thumbnail ID cannot be empty".into());
    }
    let safe_id = sanitize_id(id);
    Ok(ensure_cache_subdir(app, THUMBNAIL_DIR)?.join(thumbnail_filename(&safe_id, size)))
}

pub fn get_thumbnail_path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    thumbnail_path(app, id, None)
}

pub fn get_sized_thumbnail_path(app: &AppHandle, id: &str, size: u32) -> Result<PathBuf, String> {
    thumbnail_path(app, id, Some(normalize_thumbnail_size(size)))
}

pub fn get_variant_path(
    app: &AppHandle,
    key: &str,
    width: u32,
    height: u32,
) -> Result<PathBuf, String> {
    let hash = hash_key(key);
    Ok(ensure_cache_subdir(app, VARIANT_DIR)?.join(format!("{hash}_{width}x{height}.webp")))
}

#[tauri::command]
pub async fn save_thumbnail(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let (id, bytes) = match request.body() {
        tauri::ipc::InvokeBody::Raw(raw_bytes) => {
            validate_thumbnail_size(raw_bytes.len() as u64)?;
            let id_header = request
                .headers()
                .get("x-id")
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| "missing x-id header".to_string())?;
            (percent_decode(id_header), raw_bytes.to_vec())
        }
        tauri::ipc::InvokeBody::Json(json) => {
            let id = json
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let bytes = if let Some(arr) = json.get("bytes").and_then(|v| v.as_array()) {
                validate_thumbnail_size(arr.len() as u64)?;
                let mut byte_vec = Vec::with_capacity(arr.len());
                for (idx, item) in arr.iter().enumerate() {
                    let val = item.as_u64().ok_or_else(|| {
                        format!("Invalid byte entry at index {idx}: expected unsigned integer")
                    })?;
                    if val > 255 {
                        return Err(format!(
                            "Byte value {val} at index {idx} exceeds 255 (valid byte range 0..=255)"
                        ));
                    }
                    byte_vec.push(val as u8);
                }
                byte_vec
            } else {
                return Err("Expected raw body or JSON 'bytes' array".into());
            };
            (id, bytes)
        }
    };

    if id.is_empty() {
        return Err("Thumbnail ID cannot be empty".into());
    }

    let path = get_thumbnail_path(&app, &id)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        crate::commands::fs::write_atomic(&path, &bytes).map_err(|e| format!("{e}"))?;
        if !path.exists() {
            return Err("Failed to verify thumbnail file existence on disk".to_string());
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Failed to spawn blocking write: {e}"))?
    .map_err(|e| format!("Failed to write thumbnail to disk: {e}"))?;

    Ok(())
}

#[tauri::command]
pub async fn read_thumbnail(app: AppHandle, id: String) -> Result<tauri::ipc::Response, String> {
    let path = get_thumbnail_path(&app, &id)?;
    let bytes = read_thumbnail_bytes(&path).await?;

    Ok(tauri::ipc::Response::new(bytes))
}

async fn read_thumbnail_bytes(path: &Path) -> Result<Vec<u8>, String> {
    use tokio::io::AsyncReadExt;

    let file = match tokio::fs::File::open(path).await {
        Ok(file) => file,
        Err(err)
            if matches!(
                err.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::IsADirectory
            ) =>
        {
            return Ok(Vec::new());
        }
        Err(err) => return Err(format!("Failed to open thumbnail: {err}")),
    };
    let metadata = file.metadata().await.map_err(|err| err.to_string())?;
    if !metadata.is_file() {
        return Ok(Vec::new());
    }
    validate_thumbnail_size(metadata.len())?;
    let mut bytes = Vec::new();
    file.take(MAX_THUMBNAIL_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .await
        .map_err(|err| format!("Failed to read thumbnail: {err}"))?;
    validate_thumbnail_size(bytes.len() as u64)?;
    Ok(bytes)
}

#[tauri::command]
pub async fn get_thumbnail_url(
    app: AppHandle,
    id: String,
    size: Option<u32>,
) -> Result<Option<String>, String> {
    let req_size = size.unwrap_or(512);
    let sized_path = get_sized_thumbnail_path(&app, &id, req_size)?;
    if sized_path.exists() && sized_path.is_file() {
        return Ok(Some(crate::protocol::path_to_mangaimg_url(&sized_path)));
    }
    let default_path = get_thumbnail_path(&app, &id)?;
    if default_path.exists() && default_path.is_file() {
        Ok(Some(crate::protocol::path_to_mangaimg_url(&default_path)))
    } else {
        Ok(None)
    }
}

/// Prunes image variants cache directory if size exceeds 500 MiB or 1,000 files.
pub fn prune_cache(app: &AppHandle) -> Result<(), String> {
    let cache_dir = resolve_image_cache_dir(app)?;
    let var_dir = cache_dir.join(VARIANT_DIR);
    if !var_dir.exists() {
        return Ok(());
    }

    if let Ok(entries) = std::fs::read_dir(&var_dir) {
        let mut files: Vec<(PathBuf, std::time::SystemTime, u64)> = Vec::new();
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    let mtime = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
                    files.push((entry.path(), mtime, meta.len()));
                }
            }
        }

        let mut total_size: u64 = files.iter().map(|f| f.2).sum();
        let mut remaining = files.len();
        if total_size > 500 * 1024 * 1024 || remaining > 1000 {
            files.sort_by_key(|f| f.1); // oldest first
            for (p, _, len) in files {
                if total_size <= 400 * 1024 * 1024 && remaining <= 800 {
                    break;
                }
                if std::fs::remove_file(p).is_ok() {
                    total_size = total_size.saturating_sub(len);
                    remaining = remaining.saturating_sub(1);
                }
            }
        }
    }

    Ok(())
}

pub fn delete_thumbnail_files_sync(app: &AppHandle, id: &str) {
    if let Ok(path) = get_thumbnail_path(app, id) {
        if path.exists() {
            let _ = std::fs::remove_file(&path);
        }
    }
    for &size in &[512, 768, 1024] {
        if let Ok(sized_path) = get_sized_thumbnail_path(app, id, size) {
            if sized_path.exists() {
                let _ = std::fs::remove_file(&sized_path);
            }
        }
    }
    let _ = prune_cache(app);
}

pub fn clear_thumbnail_dirs_sync(app: &AppHandle) -> Result<(), String> {
    let cache_dir = resolve_image_cache_dir(app)?;

    let thumb_dir = cache_dir.join(THUMBNAIL_DIR);
    if thumb_dir.exists() {
        let _ = std::fs::remove_dir_all(&thumb_dir);
    }
    let var_dir = cache_dir.join(VARIANT_DIR);
    if var_dir.exists() {
        let _ = std::fs::remove_dir_all(&var_dir);
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_thumbnail(app: AppHandle, id: String) -> Result<(), String> {
    let _ = get_thumbnail_path(&app, &id)?;
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        delete_thumbnail_files_sync(&app_clone, &id);
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn clear_thumbnails(app: AppHandle) -> Result<(), String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || clear_thumbnail_dirs_sync(&app_clone))
        .await
        .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct StorageStats {
    pub db_bytes: u64,
    pub cache_bytes: u64,
    pub total_bytes: u64,
}

fn dir_size(path: &Path) -> u64 {
    let mut total = 0;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            if let Ok(metadata) = entry.metadata() {
                if metadata.is_dir() {
                    total += dir_size(&entry.path());
                } else {
                    total += metadata.len();
                }
            }
        }
    }
    total
}

#[tauri::command]
pub async fn get_storage_stats(app: AppHandle) -> Result<StorageStats, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut db_bytes = 0u64;
        if let Ok(data_dir) = app.path().app_data_dir() {
            for file_name in &["library.db", "library.db-wal", "library.db-shm"] {
                let p = data_dir.join(file_name);
                if let Ok(meta) = std::fs::metadata(&p) {
                    db_bytes += meta.len();
                }
            }
        }

        let mut cache_bytes = 0u64;
        if let Ok(cache_dir) = app.path().app_cache_dir() {
            cache_bytes += dir_size(&cache_dir.join(THUMBNAIL_DIR));
            cache_bytes += dir_size(&cache_dir.join(VARIANT_DIR));
        }

        let total_bytes = db_bytes + cache_bytes;
        Ok(StorageStats {
            db_bytes,
            cache_bytes,
            total_bytes,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn export_extension_allowed(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extensions
                .iter()
                .any(|allowed| extension.eq_ignore_ascii_case(allowed))
        })
}

async fn pick_export_destination(
    app: AppHandle,
    default_name: String,
    extensions: &[&str],
    extension_error: &str,
) -> Result<Option<PathBuf>, String> {
    let file = tokio::task::spawn_blocking(move || {
        let mut builder = app.dialog().file();
        if !default_name.is_empty() {
            builder = builder.set_file_name(&default_name);
        }
        builder.blocking_save_file()
    })
    .await
    .map_err(|e| format!("Dialog task join error: {e}"))?;
    let Some(file) = file else {
        return Ok(None);
    };
    let path = file
        .into_path()
        .map_err(|e| format!("Invalid selected file path: {e}"))?;
    if !export_extension_allowed(&path, extensions) {
        return Err(extension_error.to_string());
    }
    Ok(Some(path))
}

#[tauri::command]
pub async fn save_file_dialog(
    app: AppHandle,
    webview: tauri::Webview,
    default_name: String,
    content: Option<String>,
    report_rid: Option<tauri::ResourceId>,
) -> Result<bool, String> {
    let report = report_rid
        .map(|rid| {
            webview
                .resources_table()
                .get::<crate::import::ImportReport>(rid)
        })
        .transpose()
        .map_err(|error| error.to_string())?;
    let safe_default = Path::new(&default_name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("export.txt")
        .to_string();

    let Some(path) = pick_export_destination(
        app,
        safe_default,
        &["json", "txt"],
        "Only .json and .txt exports are permitted",
    )
    .await?
    else {
        return Ok(false);
    };

    tokio::task::spawn_blocking(move || {
        if let Some(report) = report {
            crate::commands::fs::write_atomic_with(&path, |file| report.write_to(file))
        } else {
            crate::commands::fs::write_atomic(&path, content.unwrap_or_default().as_bytes())
        }
    })
    .await
    .map_err(|e| format!("Write task join error: {e}"))?
    .map_err(|e| format!("Failed to write file: {e}"))?;
    Ok(true)
}

#[tauri::command]
pub async fn export_backup_to_file(app: AppHandle) -> Result<bool, String> {
    let db = app
        .try_state::<crate::db::DbState>()
        .ok_or_else(|| "Database state not initialized".to_string())?;

    let Some(path) = pick_export_destination(
        app.clone(),
        "manga-reader-backup.json".to_owned(),
        &["json"],
        "Only .json backup exports are permitted",
    )
    .await?
    else {
        return Ok(false);
    };

    static EXPORT_SLOT: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let _permit = EXPORT_SLOT
        .acquire()
        .await
        .map_err(|error| error.to_string())?;
    db.read_isolated(move |conn| {
        use std::io::Write;
        crate::commands::fs::write_atomic_with(&path, |file| {
            let mut writer = std::io::BufWriter::new(file);
            crate::db::write_backup_json(conn, &mut writer).map_err(std::io::Error::other)?;
            writer.flush()
        })
        .map_err(|e| crate::db::DbError::Io(e.to_string()))
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(true)
}

pub fn read_and_validate_backup_file(
    pb: &Path,
) -> Result<crate::validation::BackupPayload, String> {
    use std::io::Read;
    let file = std::fs::File::open(pb).map_err(|e| format!("Failed to open backup file: {e}"))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("Failed to inspect backup file: {e}"))?;
    if !meta.is_file() {
        return Err("Selected backup path is not a regular file.".to_string());
    }
    let limit = crate::validation::LIMIT_BACKUP_BYTES;
    if meta.len() > limit as u64 {
        return Err(format!("Backup size (bytes) exceeds limit of {limit}."));
    }

    let mut raw = Vec::with_capacity((meta.len() as usize).min(limit));
    file.take((limit + 1) as u64)
        .read_to_end(&mut raw)
        .map_err(|e| format!("Failed to read backup file: {e}"))?;
    if raw.len() > limit {
        return Err(format!("Backup size (bytes) exceeds limit of {limit}."));
    }

    let text =
        String::from_utf8(raw).map_err(|_| "Backup file is not valid UTF-8 text.".to_string())?;
    crate::validation::validate_backup_json(&text)
}

#[tauri::command]
pub async fn import_backup_from_file(app: AppHandle) -> Result<Option<serde_json::Value>, String> {
    let db = app
        .try_state::<crate::db::DbState>()
        .ok_or_else(|| "Database state not initialized".to_string())?;

    let app_clone = app.clone();
    let path_opt = tokio::task::spawn_blocking(move || {
        app_clone
            .dialog()
            .file()
            .add_filter("JSON Backup", &["json"])
            .blocking_pick_file()
    })
    .await
    .map_err(|e| format!("Dialog task join error: {e}"))?;

    let Some(file_path) = path_opt else {
        return Ok(None);
    };

    let pb = file_path
        .into_path()
        .map_err(|e| format!("Invalid selected file path: {e}"))?;

    let payload = tauri::async_runtime::spawn_blocking(move || read_and_validate_backup_file(&pb))
        .await
        .map_err(|e| format!("Validation task join error: {e}"))??;

    let applied_settings = db
        .write(move |conn| crate::db::restore_backup_tx(conn, &payload))
        .await
        .map_err(|e| e.to_string())?;
    crate::storage::invalidate_storage_cache(&app);
    crate::storage::invalidate_access_cache(&app);
    crate::commands::fs::clear_discovery_cache(&app);

    Ok(Some(applied_settings))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_percent_decode() {
        assert_eq!(percent_decode("hello"), "hello");
        assert_eq!(percent_decode("hello%20world"), "hello world");
        assert_eq!(percent_decode("%2Fpath%2Fto%2Ffile"), "/path/to/file");
        assert_eq!(percent_decode("special%3A%2B%3D"), "special:+=");
        assert_eq!(percent_decode("incomplete%2"), "incomplete%2");
    }

    #[test]
    fn test_sanitize_id() {
        let safe1 = sanitize_id("manga-123_abc");
        assert!(safe1.starts_with("t_"));
        assert_eq!(safe1.len(), 66);

        // Deterministic hashing
        assert_eq!(safe1, sanitize_id("manga-123_abc"));

        // Windows reserved device names cannot form raw filename
        let con_safe = sanitize_id("con");
        assert!(con_safe.starts_with("t_"));
        assert_ne!(con_safe, "con");
        assert_eq!(con_safe.len(), 66);

        let aux_safe = sanitize_id("aux");
        assert!(aux_safe.starts_with("t_"));
        assert_ne!(aux_safe, "aux");

        // Traversal attempts cannot escape or contain slashes
        let traversal = sanitize_id("../../etc/passwd");
        assert!(!traversal.contains(".."));
        assert!(!traversal.contains('/'));
        assert!(!traversal.contains('\\'));
        assert_eq!(traversal.len(), 66);

        // Different IDs produce different hashes
        assert_ne!(sanitize_id("manga-1"), sanitize_id("manga-2"));

        // Empty string returns empty
        assert_eq!(sanitize_id(""), "");
    }

    #[test]
    fn test_thumbnail_cache_filenames() {
        let id = sanitize_id("manga-1");
        assert_eq!(thumbnail_filename(&id, None), format!("{id}.webp"));
        for (requested, normalized) in [(320, 512), (512, 512), (768, 768), (1024, 1024)] {
            assert_eq!(normalize_thumbnail_size(requested), normalized);
            assert_eq!(
                thumbnail_filename(&id, Some(normalize_thumbnail_size(requested))),
                format!("{id}_{normalized}.webp")
            );
        }
        assert_eq!(thumbnail_filename(&id, Some(320)), format!("{id}_320.webp"));
    }

    #[tokio::test]
    async fn thumbnail_reads_enforce_size_limit() {
        let path = std::env::temp_dir().join(format!("manga-thumbnail-{}", uuid::Uuid::new_v4()));
        assert!(read_thumbnail_bytes(&path).await.unwrap().is_empty());
        tokio::fs::write(&path, b"cover").await.unwrap();
        assert_eq!(read_thumbnail_bytes(&path).await.unwrap(), b"cover");
        let file = tokio::fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .await
            .unwrap();
        file.set_len(MAX_THUMBNAIL_BYTES as u64 + 1).await.unwrap();
        drop(file);
        let error = read_thumbnail_bytes(&path).await.unwrap_err();
        tokio::fs::remove_file(&path).await.unwrap();
        assert!(error.contains("exceeds maximum size"));
    }

    #[test]
    fn test_hash_key() {
        let hash1 = hash_key("path/to/image.png");
        let hash2 = hash_key("path/to/image.png");
        assert_eq!(
            hash1, hash2,
            "Identical inputs must produce identical hashes"
        );
        assert!(hash1.starts_with("v_"));

        let hash3 = hash_key("path/to/image2.png");
        assert_ne!(
            hash1, hash3,
            "Different inputs must produce different hashes"
        );

        assert_eq!(
            hash1.len(),
            66,
            "Hash key must be 66-char prefixed SHA-256 string"
        );
        assert!(hash1[2..].chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn test_export_destination_extensions() {
        let report = &["json", "txt"];
        let backup = &["json"];
        assert!(export_extension_allowed(Path::new("library.JSON"), backup));
        assert!(export_extension_allowed(Path::new("report.TXT"), report));
        assert!(!export_extension_allowed(Path::new("report.txt"), backup));
        assert!(!export_extension_allowed(
            Path::new("report.txt.exe"),
            report
        ));
        assert!(!export_extension_allowed(Path::new("report"), report));
    }

    #[test]
    fn test_read_and_validate_backup_file() {
        let dir = std::env::temp_dir().join(format!(
            "manga_backup_read_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = std::fs::create_dir_all(&dir);

        let valid_path = dir.join("valid.json");
        std::fs::write(
            &valid_path,
            r#"{"version": 2, "manga": [], "settings": {}}"#,
        )
        .unwrap();
        let parsed = read_and_validate_backup_file(&valid_path).unwrap();
        assert_eq!(parsed.version, 2);
        assert!(parsed.manga.is_empty());

        let invalid_path = dir.join("invalid.json");
        std::fs::write(&invalid_path, r#"{"version": 99, "manga": []}"#).unwrap();
        assert!(read_and_validate_backup_file(&invalid_path).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
