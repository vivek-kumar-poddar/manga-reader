use rusqlite::{Connection, Row, params};

use super::{DbResult, PositionRecord};

pub(super) const UPSERT_PROGRESS: &str = "
    INSERT INTO progress (manga_id, chapter_id, chapter_name, read, page, path, fraction, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
    ON CONFLICT(manga_id, chapter_id) DO UPDATE SET
        chapter_name = excluded.chapter_name,
        read = excluded.read,
        page = excluded.page,
        path = excluded.path,
        fraction = excluded.fraction,
        updated_at = excluded.updated_at
";

pub(super) const INSERT_BOOKMARK: &str = "
    INSERT INTO bookmarks (manga_id, chapter_id, chapter_name, page, path, fraction, manga_bookmark, timestamp, note)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
";

pub(super) fn bookmark_chapter_id(conn: &Connection, manga_id: &str, chapter_name: &str) -> String {
    conn.query_row(
        "SELECT chapter_id FROM chapters WHERE manga_id = ?1 AND (name = ?2 OR chapter_id = ?2) LIMIT 1",
        params![manga_id, chapter_name],
        |row| row.get(0),
    )
    .unwrap_or_else(|_| chapter_name.to_owned())
}

fn bookmark_position(row: &Row<'_>) -> rusqlite::Result<PositionRecord> {
    Ok(PositionRecord {
        page: row.get::<_, i64>(0)? as u32,
        path: row.get(1)?,
        fraction: row.get(2)?,
        manga_bookmark: Some(row.get::<_, i64>(3)? == 1),
        timestamp: Some(row.get(4)?),
        note: row.get(5)?,
    })
}

pub(super) fn load_chapter_bookmarks(
    conn: &Connection,
    manga_id: &str,
    chapter_id: &str,
    chapter_name: &str,
) -> DbResult<Vec<PositionRecord>> {
    let mut stmt = conn.prepare(
        "SELECT page, path, fraction, manga_bookmark, timestamp, note FROM bookmarks WHERE manga_id = ?1 AND (chapter_id = ?2 OR chapter_name = ?3) ORDER BY id ASC",
    )?;
    let rows = stmt.query_map(
        params![manga_id, chapter_id, chapter_name],
        bookmark_position,
    )?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub(super) fn insert_bookmark(
    conn: &Connection,
    manga_id: &str,
    chapter_id: &str,
    chapter_name: &str,
    position: &PositionRecord,
    now: f64,
) -> DbResult<()> {
    conn.execute(
        INSERT_BOOKMARK,
        params![
            manga_id,
            chapter_id,
            chapter_name,
            position.page as i64,
            position.path,
            position.fraction,
            i64::from(position.manga_bookmark.unwrap_or(false)),
            position.timestamp.unwrap_or(now),
            position.note,
        ],
    )?;
    Ok(())
}
