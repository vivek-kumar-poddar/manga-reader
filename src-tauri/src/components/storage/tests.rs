use super::access_cache::{ACCESS_CACHE_TTL_MS, AccessCacheState, MAX_ACCESS_CACHE_ENTRIES};
use super::cache::StorageCacheState;
use super::page_io::validate_page_relative_path;
use crate::db::{BookmarkedIdsResponse, SummaryRecord};

fn sample_summary(id: &str) -> SummaryRecord {
    SummaryRecord {
        id: id.into(),
        slug: Some(id.into()),
        title: "Sample".into(),
        local_path: None,
        last_chapter: 0,
        added_at: 100.0,
        updated_at: 200.0,
        revision: Some(1),
        sort: None,
        chapter_count: 1,
        chapters_read: 0,
        last_chapter_name: "Ch 1".into(),
        has_progress: false,
        indexed_at: 200.0,
    }
}

#[test]
fn test_storage_cache_state_generational_invalidation() {
    let cache = StorageCacheState::default();
    assert!(cache.get_summaries().is_none());
    assert!(cache.get_bookmarks().is_none());

    let gen1 = cache.generation();
    cache.set_summaries_if_gen(gen1, vec![sample_summary("m-1")]);
    cache.set_bookmarks_if_gen(
        gen1,
        BookmarkedIdsResponse {
            all_bookmarked_ids: vec!["m-1".into()],
            manga_bookmarked_ids: vec!["m-1".into()],
        },
    );
    assert_eq!(cache.get_summaries().unwrap().len(), 1);
    assert_eq!(
        cache.get_bookmarks().unwrap().all_bookmarked_ids,
        vec!["m-1"]
    );

    // Simulate concurrent write invalidating while an older reader holds stale generation
    let stale_gen = cache.generation();
    cache.invalidate();
    cache.set_summaries_if_gen(stale_gen, vec![sample_summary("stale")]);
    assert!(cache.get_summaries().is_none());
    assert!(cache.get_bookmarks().is_none());

    // Bookmark-only invalidation keeps summaries intact
    let gen2 = cache.generation();
    cache.set_summaries_if_gen(gen2, vec![sample_summary("m-2")]);
    cache.set_bookmarks_if_gen(
        gen2,
        BookmarkedIdsResponse {
            all_bookmarked_ids: vec!["m-2".into()],
            manga_bookmarked_ids: vec![],
        },
    );
    cache.invalidate_bookmarks();
    assert_eq!(cache.get_summaries().unwrap()[0].id, "m-2");
    assert!(cache.get_bookmarks().is_none());
}

#[test]
fn test_access_cache_state_ttl_and_invalidation() {
    let cache = AccessCacheState::default();
    let key = AccessCacheState::make_key(Some("m-1"), Some("C:/Manga")).unwrap();
    assert_eq!(key, "id:m-1");

    cache.set_at(key.clone(), true, 1000);
    assert_eq!(
        cache.get_at(&key, 1000 + ACCESS_CACHE_TTL_MS - 1),
        Some(true)
    );
    assert_eq!(cache.get_at(&key, 1000 + ACCESS_CACHE_TTL_MS), None);

    cache.set_at(key.clone(), false, 2000);
    assert_eq!(cache.get_at(&key, 2500), Some(false));
    cache.invalidate_all();
    assert_eq!(cache.get_at(&key, 2500), None);
}

#[test]
fn test_access_cache_state_prunes_expired_and_bounds_capacity() {
    let cache = AccessCacheState::default();
    for i in 0..MAX_ACCESS_CACHE_ENTRIES {
        cache.set_at(format!("id:expired-{i}"), true, 100);
    }
    // Inserting after TTL should prune all expired entries and hold only the new one
    let later = 100 + ACCESS_CACHE_TTL_MS + 1;
    cache.set_at("id:fresh".into(), true, later);
    assert_eq!(cache.get_at("id:fresh", later), Some(true));
    assert_eq!(cache.get_at("id:expired-0", 150), None);

    // Inserting live entries beyond MAX_ACCESS_CACHE_ENTRIES evicts oldest entry
    for i in 0..(MAX_ACCESS_CACHE_ENTRIES + 5) {
        cache.set_at(format!("id:live-{i}"), true, later + i as u64);
    }
    let check_time = later + MAX_ACCESS_CACHE_ENTRIES as u64 + 5;
    assert_eq!(cache.get_at("id:fresh", check_time), None);
    assert_eq!(
        cache.get_at(
            &format!("id:live-{}", MAX_ACCESS_CACHE_ENTRIES + 4),
            check_time
        ),
        Some(true)
    );
}

#[test]
fn test_validate_page_relative_path_security() {
    assert_eq!(
        validate_page_relative_path("Chapter 1/01.jpg").unwrap(),
        "Chapter 1/01.jpg"
    );
    assert!(validate_page_relative_path("../secret.jpg").is_err());
    assert!(validate_page_relative_path("C:/Windows/01.jpg").is_err());
    assert!(validate_page_relative_path("").is_err());
}
