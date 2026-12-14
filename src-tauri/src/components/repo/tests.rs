use super::lifecycle::save_manga_checked;
use super::limits::{validate_bookmarks_limit, validate_manga_limits};
use super::migration::{RawLegacyMigrationInput, prepare_legacy_payload};
use crate::db::{ChapterRecord, MangaRecord, PageRecord, PositionRecord, init_db};
use rusqlite::Connection;

fn make_manga(id: &str, path: &str) -> MangaRecord {
    MangaRecord {
        id: id.into(),
        slug: None,
        title: "Test Series".into(),
        local_path: Some("C:/Manga/Test".into()),
        last_chapter: 0,
        added_at: 100.0,
        updated_at: 100.0,
        revision: None,
        sort: None,
        chapters: vec![ChapterRecord {
            id: Some("ch-1".into()),
            name: "Chapter 1".into(),
            read: false,
            position: None,
            bookmarks: None,
            pages: vec![PageRecord {
                name: "01.jpg".into(),
                path: path.into(),
                width: 800,
                height: 1200,
                size: Some(128),
                modified: Some(10.0),
                dimensions_pending: None,
            }],
        }],
    }
}

#[test]
fn test_validate_manga_and_bookmark_limits() {
    let ok = make_manga("m-1", "ch1/01.jpg");
    assert_eq!(validate_manga_limits(&ok).unwrap(), 1);

    let traversal = make_manga("m-bad", "../secret.jpg");
    assert!(validate_manga_limits(&traversal).is_err());

    let mut pending_zero = make_manga("m-pending", "ch1/01.jpg");
    pending_zero.chapters[0].pages[0].width = 0;
    pending_zero.chapters[0].pages[0].height = 0;
    pending_zero.chapters[0].pages[0].dimensions_pending = Some(true);
    assert_eq!(validate_manga_limits(&pending_zero).unwrap(), 1);

    assert!(validate_bookmarks_limit(1000).is_ok());
    assert!(validate_bookmarks_limit(1001).is_err());
}

#[test]
fn test_save_manga_checked_enforces_limits() {
    let mut conn = Connection::open_in_memory().unwrap();
    init_db(&conn).unwrap();

    let valid = make_manga("checked-1", "ch1/01.jpg");
    let res = save_manga_checked(&mut conn, &valid).unwrap();
    assert_eq!(res.slug, "test-series");
    assert_eq!(res.revision, 1);

    let invalid = make_manga("checked-2", "/abs/01.jpg");
    assert!(save_manga_checked(&mut conn, &invalid).is_err());
}

#[test]
fn test_prepare_legacy_payload_preserves_local_path_and_empty_marker() {
    let empty = prepare_legacy_payload(RawLegacyMigrationInput {
        titles: vec![],
        settings: None,
    })
    .unwrap();
    assert!(empty.manga.is_empty());

    let raw = RawLegacyMigrationInput {
        titles: vec![serde_json::json!({
            "id": "legacy-1",
            "title": "Legacy Title",
            "localPath": "D:/Manga/Legacy",
            "lastChapter": 0,
            "addedAt": 100.0,
            "updatedAt": 200.0,
            "chapters": [{
                "name": "Ch 1",
                "read": false,
                "pages": [{
                    "name": "01.jpg",
                    "path": "ch1/01.jpg",
                    "width": 800,
                    "height": 1200
                }]
            }]
        })],
        settings: Some(serde_json::json!({ "theme": "dark" })),
    };
    let prepared = prepare_legacy_payload(raw).unwrap();
    assert_eq!(prepared.manga.len(), 1);
    assert_eq!(
        prepared.manga[0].local_path.as_deref(),
        Some("D:/Manga/Legacy")
    );
    assert_eq!(prepared.settings["theme"], "dark");

    // Verify bookmark limit error helper matches
    let mut too_many_bms = make_manga("bm-limit", "ch1/01.jpg");
    too_many_bms.chapters[0].bookmarks = Some(
        (0..1001)
            .map(|i| PositionRecord {
                page: i as u32,
                path: None,
                fraction: 0.0,
                manga_bookmark: None,
                timestamp: None,
                note: None,
            })
            .collect(),
    );
    assert!(validate_manga_limits(&too_many_bms).is_err());
}
