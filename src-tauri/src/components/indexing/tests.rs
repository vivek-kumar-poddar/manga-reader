use super::background::compute_chapter_index_order;
use super::matching::{chapter_match, generate_slug, matching_position};
use super::types::{
    IndexOptions, PageDto, PositionDto, PreviousChapterDto, PreviousMangaDto, PreviousPageDto,
};

#[test]
fn test_generate_slug() {
    assert_eq!(generate_slug("One Piece (Digital)"), "one-piece-digital");
    assert_eq!(
        generate_slug("Attack on Titan: Vol 1"),
        "attack-on-titan-vol-1"
    );
    assert_eq!(generate_slug("   "), "manga");
    assert_eq!(generate_slug("---"), "manga");
    assert_eq!(generate_slug("bookmarks"), "manga");
    assert_eq!(generate_slug("index.html"), "manga");
    // Verify combining marks (e.g. Devanagari vowel signs) are preserved without hyphen splitting
    assert_eq!(generate_slug("हिंदी मंगा"), "हिंदी-मंगा");
}

#[test]
fn test_matching_position_exact_path() {
    let pages = vec![
        PageDto {
            name: "01.jpg".into(),
            path: "ch1/01.jpg".into(),
            width: 800,
            height: 1200,
            size: Some(100),
            modified: Some(1000.0),
            dimensions_pending: false,
        },
        PageDto {
            name: "02.jpg".into(),
            path: "ch1/02.jpg".into(),
            width: 800,
            height: 1200,
            size: Some(100),
            modified: Some(1000.0),
            dimensions_pending: false,
        },
    ];

    let pos = PositionDto {
        page: 0,
        path: Some("ch1/02.jpg".into()),
        fraction: Some(0.4),
        manga_bookmark: Some(true),
        timestamp: Some(12345.0),
        note: None,
    };

    let matched = matching_position(&pos, &pages, &[]).expect("should match");
    assert_eq!(matched.page, 1);
    assert_eq!(matched.path, Some("ch1/02.jpg".into()));
    assert_eq!(matched.fraction, Some(0.4));
    assert_eq!(matched.manga_bookmark, Some(true));
    assert_eq!(matched.timestamp, Some(12345.0));
}

#[test]
fn test_matching_position_leaf_fallback() {
    let pages = vec![PageDto {
        name: "02.jpg".into(),
        path: "new_folder/02.jpg".into(),
        width: 800,
        height: 1200,
        size: Some(100),
        modified: Some(1000.0),
        dimensions_pending: false,
    }];

    let pos = PositionDto {
        page: 5,
        path: Some("old_folder/02.jpg".into()),
        fraction: Some(0.5),
        manga_bookmark: None,
        timestamp: None,
        note: None,
    };

    let matched = matching_position(&pos, &pages, &[]).expect("should match");
    assert_eq!(matched.page, 0);
    assert_eq!(matched.path, Some("new_folder/02.jpg".into()));
    assert_eq!(matched.fraction, Some(0.5));
}

#[test]
fn test_chapter_match_exact_and_renamed() {
    let pages = vec![
        PageDto {
            name: "01.jpg".into(),
            path: "new_ch1/01.jpg".into(),
            width: 800,
            height: 1200,
            size: Some(100),
            modified: Some(1000.0),
            dimensions_pending: false,
        },
        PageDto {
            name: "02.jpg".into(),
            path: "new_ch1/02.jpg".into(),
            width: 800,
            height: 1200,
            size: Some(200),
            modified: Some(2000.0),
            dimensions_pending: false,
        },
    ];

    let prev = PreviousMangaDto {
        id: "m-1".into(),
        title: "Title".into(),
        slug: Some("title".into()),
        last_chapter: Some(0),
        added_at: Some(1000.0),
        revision: Some(2),
        chapters: vec![
            PreviousChapterDto {
                name: "Old Ch 1".into(),
                read: Some(true),
                position: None,
                bookmarks: None,
                pages: vec![
                    PreviousPageDto {
                        name: "01.jpg".into(),
                        path: "old_ch1/01.jpg".into(),
                        width: Some(800),
                        height: Some(1200),
                        size: Some(100),
                        modified: Some(1000.0),
                        dimensions_pending: Some(false),
                    },
                    PreviousPageDto {
                        name: "02.jpg".into(),
                        path: "old_ch1/02.jpg".into(),
                        width: Some(800),
                        height: Some(1200),
                        size: Some(200),
                        modified: Some(2000.0),
                        dimensions_pending: Some(false),
                    },
                ],
            },
            PreviousChapterDto {
                name: "Exact Chapter".into(),
                read: Some(false),
                position: None,
                bookmarks: None,
                pages: vec![],
            },
        ],
    };

    // 1. Exact match
    let exact = chapter_match("Exact Chapter", &[], Some(&prev));
    assert!(exact.is_some());
    assert_eq!(exact.unwrap().name, "Exact Chapter");

    // 2. Renamed match
    let renamed = chapter_match("Different Name", &pages, Some(&prev));
    assert!(renamed.is_some());
    assert_eq!(renamed.unwrap().name, "Old Ch 1");
}

#[test]
fn test_indexing_grouping_logic() {
    use crate::commands::fs::{chapter_name_from_path, is_cover_filename};

    assert_eq!(chapter_name_from_path("Chapter 1/01.jpg"), "Chapter 1");
    assert_eq!(
        chapter_name_from_path("Volume 1/Chapter 1/01.jpg"),
        "Volume 1 / Chapter 1"
    );
    assert_eq!(chapter_name_from_path("01.jpg"), "Root pages");
    assert!(is_cover_filename("CoVeR.jpg"));
    assert!(is_cover_filename("thumbnail.backup.png"));
    assert!(!is_cover_filename("cover-page.png"));
}

#[test]
fn test_index_options_title_override_and_job_id() {
    let opts = IndexOptions {
        hard_refresh: None,
        add_separately: false,
        sort: Some("natural".to_string()),
        previous: None,
        target_id: None,
        warm_chapters: Some(3),
        job_id: Some("job-custom-123".to_string()),
        title: Some("Confirmed Manga Title".to_string()),
    };

    let title_name = opts
        .title
        .as_ref()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| "Fallback".to_string());

    assert_eq!(title_name, "Confirmed Manga Title");
    assert_eq!(generate_slug(&title_name), "confirmed-manga-title");
    assert_eq!(opts.job_id.as_deref(), Some("job-custom-123"));
}

#[test]
fn test_compute_chapter_index_order_fixtures() {
    #[derive(serde::Deserialize)]
    struct Fixture {
        name: String,
        count: usize,
        priority: Option<usize>,
        order: Vec<usize>,
    }

    let fixtures: Vec<Fixture> = serde_json::from_str(include_str!(
        "../../../../tests/fixtures/chapter-order.json"
    ))
    .unwrap();
    for fixture in fixtures {
        assert_eq!(
            compute_chapter_index_order(fixture.count, fixture.priority),
            fixture.order,
            "{}",
            fixture.name
        );
    }
}

#[test]
fn position_conversion_preserves_bookmark_metadata() {
    let mut position = PositionDto {
        page: 7,
        path: Some("chapter/008.jpg".into()),
        fraction: Some(0.375),
        manga_bookmark: Some(true),
        timestamp: Some(1234.0),
        note: Some("A saved note".into()),
    };
    let record = crate::db::PositionRecord::from(position.clone());
    assert_eq!(PositionDto::from(record), position);
    position.fraction = None;
    assert_eq!(crate::db::PositionRecord::from(position).fraction, 0.0);
}
