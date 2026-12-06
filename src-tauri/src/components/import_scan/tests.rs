use crate::commands::fs::{DiscoveredChapter, DiscoveredPage, DiscoveredTitle, LibraryDiscovery};
use crate::import::ChapterPreviewDto;

use super::discovery::{build_desktop_source_discovery, extract_folder_title};

fn dummy_page(name: &str) -> DiscoveredPage {
    DiscoveredPage {
        name: name.to_string(),
        relative_path: name.to_string(),
        absolute_path: format!("C:/Manga/Series/{name}"),
        width: Some(800),
        height: Some(1200),
        size: 1024,
        modified: 1000.0,
    }
}

#[test]
fn test_extract_folder_title_handles_separators() {
    assert_eq!(extract_folder_title("C:\\Manga\\One Piece"), "One Piece");
    assert_eq!(extract_folder_title("C:\\Manga\\One Piece\\"), "One Piece");
    assert_eq!(
        extract_folder_title("/mnt/library/Chainsaw Man/"),
        "Chainsaw Man"
    );
    assert_eq!(extract_folder_title("SingleName"), "SingleName");
}

#[test]
fn test_build_desktop_source_discovery_shapes_chapter_previews() {
    let discovery = LibraryDiscovery {
        root_path: "C:/Manga/Series".to_string(),
        total_files: 3,
        titles: vec![DiscoveredTitle {
            title: "Series".to_string(),
            root_path: "C:/Manga/Series".to_string(),
            total_images: 3,
            cover_path: None,
            chapters: vec![
                DiscoveredChapter {
                    name: "Ch 1".to_string(),
                    pages: vec![dummy_page("01.jpg"), dummy_page("02.jpg")],
                },
                DiscoveredChapter {
                    name: "Ch 2".to_string(),
                    pages: vec![dummy_page("01.jpg")],
                },
            ],
        }],
    };

    let dto = build_desktop_source_discovery("C:\\Manga\\Series\\", &discovery);
    assert_eq!(dto.title, "Series");
    assert_eq!(dto.local_path, "C:/Manga/Series");
    assert_eq!(dto.candidate_count, 3);
    assert_eq!(
        dto.chapters,
        vec![
            ChapterPreviewDto {
                name: "Ch 1".to_string(),
                page_count: 2,
            },
            ChapterPreviewDto {
                name: "Ch 2".to_string(),
                page_count: 1,
            },
        ]
    );
}

#[test]
fn test_build_desktop_source_discovery_empty_library_fallback() {
    let empty = LibraryDiscovery {
        root_path: String::new(),
        total_files: 0,
        titles: Vec::new(),
    };

    let dto = build_desktop_source_discovery("/tmp/EmptyManga", &empty);
    assert_eq!(dto.title, "EmptyManga");
    assert_eq!(dto.local_path, "/tmp/EmptyManga");
    assert_eq!(dto.candidate_count, 0);
    assert!(dto.chapters.is_empty());
}
