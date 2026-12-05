use crate::db::{BookmarkedIdsResponse, SummaryRecord};
use std::sync::RwLock;

#[derive(Default)]
struct CacheInner {
    generation: u64,
    summaries: Option<Vec<SummaryRecord>>,
    bookmarks: Option<BookmarkedIdsResponse>,
}

#[derive(Default)]
pub struct StorageCacheState {
    inner: RwLock<CacheInner>,
}

impl StorageCacheState {
    pub fn generation(&self) -> u64 {
        self.inner.read().unwrap().generation
    }

    pub fn invalidate(&self) {
        let mut lock = self.inner.write().unwrap();
        lock.generation = lock.generation.wrapping_add(1);
        lock.summaries = None;
        lock.bookmarks = None;
    }

    pub fn invalidate_bookmarks(&self) {
        let mut lock = self.inner.write().unwrap();
        lock.generation = lock.generation.wrapping_add(1);
        lock.bookmarks = None;
    }

    pub fn get_summaries(&self) -> Option<Vec<SummaryRecord>> {
        self.inner.read().unwrap().summaries.clone()
    }

    pub fn set_summaries_if_gen(&self, expected_gen: u64, summaries: Vec<SummaryRecord>) {
        let mut lock = self.inner.write().unwrap();
        if lock.generation == expected_gen {
            lock.summaries = Some(summaries);
        }
    }

    pub fn get_bookmarks(&self) -> Option<BookmarkedIdsResponse> {
        self.inner.read().unwrap().bookmarks.clone()
    }

    pub fn set_bookmarks_if_gen(&self, expected_gen: u64, bookmarks: BookmarkedIdsResponse) {
        let mut lock = self.inner.write().unwrap();
        if lock.generation == expected_gen {
            lock.bookmarks = Some(bookmarks);
        }
    }
}

pub fn invalidate_storage_cache(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(cache) = app.try_state::<StorageCacheState>() {
        cache.invalidate();
    }
}

pub fn invalidate_storage_bookmarks(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(cache) = app.try_state::<StorageCacheState>() {
        cache.invalidate_bookmarks();
    }
}
