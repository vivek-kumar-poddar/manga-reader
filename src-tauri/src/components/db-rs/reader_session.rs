use rusqlite::{Connection, OptionalExtension};

use super::{
    DbResult, MangaRecord, OpenReaderRequest, ReaderChapterSummary,
    queries::{apply_reader_position, get_manga_scoped, resolve_chapter_index, resolve_reader_id},
};

pub type ScopedReader = (MangaRecord, usize, Vec<ReaderChapterSummary>);

pub(super) fn prepare_reader_session(
    conn: &Connection,
    req: &OpenReaderRequest,
) -> DbResult<Option<ScopedReader>> {
    let tx = conn.unchecked_transaction()?;
    let Some(id) = resolve_reader_id(&tx, req)? else {
        return Ok(None);
    };
    let Some(last_chapter) = tx
        .query_row(
            "SELECT last_chapter FROM manga WHERE id = ?1",
            [&id],
            |row| row.get::<_, usize>(0),
        )
        .optional()?
    else {
        return Ok(None);
    };

    let manifest = {
        let mut stmt = tx.prepare(
            "SELECT
               (SELECT COUNT(*) FROM pages p WHERE p.manga_id = c.manga_id AND p.chapter_id = c.chapter_id),
               EXISTS (SELECT 1 FROM pages p WHERE p.manga_id = c.manga_id AND p.chapter_id = c.chapter_id
                   AND (p.dimensions_pending = 1 OR p.width = 0 OR p.height = 0))
             FROM chapters c WHERE c.manga_id = ?1 ORDER BY c.chapter_idx",
        )?;
        stmt.query_map([&id], |row| {
            Ok(ReaderChapterSummary {
                page_count: row.get(0)?,
                has_pending_dimensions: row.get(1)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?
    };
    let fallback = if req.manga_id.is_some() {
        req.query_chapter.unwrap_or(last_chapter)
    } else {
        last_chapter
    };
    let index = resolve_chapter_index(req.chapter_segment.as_deref(), manifest.len(), fallback);
    let Some(mut manga) = get_manga_scoped(&tx, &id, Some(index))? else {
        return Ok(None);
    };
    apply_reader_position(&mut manga, index, req);
    tx.commit()?;
    Ok(Some((manga, index, manifest)))
}
