use std::collections::HashMap;
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

pub const ACCESS_CACHE_TTL_MS: u64 = 15_000;
pub const MAX_ACCESS_CACHE_ENTRIES: usize = 2048;

#[derive(Debug, Clone, Copy)]
struct AccessEntry {
    granted: bool,
    expires_at_ms: u64,
}

#[derive(Default)]
pub struct AccessCacheState {
    entries: RwLock<HashMap<String, AccessEntry>>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

impl AccessCacheState {
    pub fn make_key(manga_id: Option<&str>, local_path: Option<&str>) -> Option<String> {
        if let Some(id) = manga_id.map(str::trim).filter(|s| !s.is_empty()) {
            Some(format!("id:{id}"))
        } else {
            local_path
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|p| format!("path:{p}"))
        }
    }

    pub fn get_at(&self, key: &str, now: u64) -> Option<bool> {
        let lock = self.entries.read().unwrap();
        lock.get(key)
            .filter(|e| now < e.expires_at_ms)
            .map(|e| e.granted)
    }

    pub fn get(&self, key: &str) -> Option<bool> {
        self.get_at(key, now_ms())
    }

    pub fn set_at(&self, key: String, granted: bool, now: u64) {
        let mut lock = self.entries.write().unwrap();
        if !lock.contains_key(&key) && lock.len() >= MAX_ACCESS_CACHE_ENTRIES {
            lock.retain(|_, entry| now < entry.expires_at_ms);
            if lock.len() >= MAX_ACCESS_CACHE_ENTRIES {
                if let Some(oldest_key) = lock
                    .iter()
                    .min_by_key(|(_, entry)| entry.expires_at_ms)
                    .map(|(k, _)| k.clone())
                {
                    lock.remove(&oldest_key);
                }
            }
        }
        lock.insert(
            key,
            AccessEntry {
                granted,
                expires_at_ms: now.saturating_add(ACCESS_CACHE_TTL_MS),
            },
        );
    }

    pub fn set(&self, key: String, granted: bool) {
        self.set_at(key, granted, now_ms());
    }

    pub fn invalidate_all(&self) {
        self.entries.write().unwrap().clear();
    }

    pub fn invalidate_key(&self, key: &str) {
        self.entries.write().unwrap().remove(key);
    }
}

pub fn invalidate_access_cache(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(cache) = app.try_state::<AccessCacheState>() {
        cache.invalidate_all();
    }
}
