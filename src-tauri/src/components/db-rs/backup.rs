use super::error::{DbError, DbResult};
use super::models::MangaRecord;
use super::queries::{get_manga, get_settings, list_library};
use super::schema::insert_or_replace_manga;
use rusqlite::Connection;
use std::io::Write;

pub fn export_backup_json(conn: &Connection) -> DbResult<String> {
    let mut bytes = Vec::new();
    write_backup_json(conn, &mut bytes)?;
    String::from_utf8(bytes).map_err(|e| DbError::Serialization(e.to_string()))
}

pub fn write_backup_json(conn: &Connection, mut writer: impl Write) -> DbResult<()> {
    let tx = conn.unchecked_transaction()?;
    let io_error = |err: std::io::Error| DbError::Io(err.to_string());
    writer
        .write_all(br#"{"version":2,"manga":["#)
        .map_err(io_error)?;
    let mut first = true;
    for summary in list_library(&tx)? {
        if let Some(manga) = get_manga(&tx, &summary.id)? {
            if !first {
                writer.write_all(b",").map_err(io_error)?;
            }
            serde_json::to_writer(&mut writer, &manga)?;
            first = false;
        }
    }

    let settings = get_settings(&tx, "global")?.unwrap_or_else(|| {
        serde_json::json!({
            "theme": "system",
            "mode": "continuous",
            "layout": "max",
            "maxWidth": 920,
            "seconds": 3.0,
            "advance": true,
            "reduced": false,
            "lowQuality": false,
            "customSeconds": false,
            "autoHideBars": true,
            "resumeDelay": 1.8,
            "direction": "ltr",
            "spread": false,
            "singleCover": true,
            "endAction": "next",
            "fontSizeTitle": 28,
            "fontSizeUi": 15,
            "fontSizeButton": 14,
            "fontSizeScale": 1.0,
            "confirmDelete": false
        })
    });

    writer.write_all(br#"],"settings":"#).map_err(io_error)?;
    serde_json::to_writer(&mut writer, &settings)?;
    writer.write_all(b"}").map_err(io_error)?;
    tx.commit()?;
    Ok(())
}

pub fn restore_backup_tx(
    conn: &mut Connection,
    payload: &crate::validation::BackupPayload,
) -> DbResult<serde_json::Value> {
    let tx = conn.transaction()?;

    // Load existing local_path and slug for preservation
    let mut existing_info: std::collections::HashMap<String, (Option<String>, String)> =
        std::collections::HashMap::new();
    {
        let mut stmt = tx.prepare("SELECT id, local_path, slug FROM manga")?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        for (id, local_path, slug) in rows.flatten() {
            existing_info.insert(id, (local_path, slug));
        }
    }

    for valid_m in &payload.manga {
        let mut m_rec = MangaRecord::from(valid_m.clone());
        if let Some((existing_path, existing_slug)) = existing_info.get(&m_rec.id) {
            if m_rec.local_path.is_none() && existing_path.is_some() {
                m_rec.local_path = existing_path.clone();
            }
            if m_rec.slug.is_none() {
                m_rec.slug = Some(existing_slug.clone());
            }
        }
        insert_or_replace_manga(&tx, &m_rec)?;
    }

    let norm_settings = crate::validation::normalize_settings(&payload.settings);
    let settings_str = serde_json::to_string(&norm_settings)?;
    tx.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('global', ?1)",
        rusqlite::params![settings_str],
    )?;

    tx.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('migrated', '1')",
        rusqlite::params![],
    )?;

    tx.commit()?;

    Ok(norm_settings)
}
