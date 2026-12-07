use super::atomic::write_atomic;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use tauri::{AppHandle, Manager};

#[derive(Default)]
pub struct AllowedRoots {
    roots: RwLock<RootSets>,
    persistence: Mutex<()>,
}

#[derive(Default)]
struct RootSets {
    active: HashSet<PathBuf>,
    unavailable: HashSet<PathBuf>,
}

pub fn resolve_canonical_path(path: &Path) -> Option<PathBuf> {
    if let Ok(c) = dunce::canonicalize(path) {
        return Some(c);
    }
    // If the leaf does not exist on disk, canonicalize its closest existing ancestor
    let mut remaining = Vec::new();
    let mut current = path;
    while let Some(parent) = current.parent() {
        if let Some(file_name) = current.file_name() {
            remaining.push(file_name);
        }
        if let Ok(c) = dunce::canonicalize(parent) {
            let mut resolved = c;
            for comp in remaining.into_iter().rev() {
                resolved.push(comp);
            }
            return Some(resolved);
        }
        current = parent;
    }
    None
}

impl AllowedRoots {
    pub fn new(active: HashSet<PathBuf>, unavailable: HashSet<PathBuf>) -> Self {
        Self {
            roots: RwLock::new(RootSets {
                active,
                unavailable,
            }),
            persistence: Mutex::new(()),
        }
    }

    pub fn is_allowed(&self, path: &Path) -> bool {
        // Fail closed if path cannot be canonicalized to an existing ancestor
        let canonical = match resolve_canonical_path(path) {
            Some(c) => c,
            None => return false,
        };
        if canonical
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return false;
        }

        let to_check = {
            let roots = self.roots.read().unwrap();
            if roots.active.iter().any(|root| canonical.starts_with(root)) {
                return true;
            }
            roots.unavailable.clone()
        };
        // Disconnected drives can block canonicalization. Leave the registry unlocked.
        for unavailable in to_check {
            if let Ok(resolved) = dunce::canonicalize(&unavailable) {
                if !canonical.starts_with(&resolved) {
                    continue;
                }
                let mut roots = self.roots.write().unwrap();
                if roots.unavailable.remove(&unavailable) {
                    roots.active.insert(resolved);
                    return true;
                }
                if roots.active.contains(&resolved) {
                    return true;
                }
            }
        }
        false
    }

    pub fn add_root(&self, path: PathBuf) {
        if let Ok(canonical) = dunce::canonicalize(&path) {
            self.roots.write().unwrap().active.insert(canonical);
        } else {
            // Fail closed for active authorization; preserve separately for relinking
            self.roots.write().unwrap().unavailable.insert(path);
        }
    }

    pub fn revoke_root(&self, path: &Path) -> bool {
        let canonical = dunce::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        let mut roots = self.roots.write().unwrap();
        let before = roots.active.len() + roots.unavailable.len();
        roots.active.retain(|root| !root.starts_with(&canonical));
        roots
            .unavailable
            .retain(|root| !root.starts_with(path) && !root.starts_with(&canonical));
        before != roots.active.len() + roots.unavailable.len()
    }

    pub fn clear(&self) {
        *self.roots.write().unwrap() = RootSets::default();
    }

    pub fn get_roots(&self) -> Vec<PathBuf> {
        let roots = self.roots.read().unwrap();
        roots.active.union(&roots.unavailable).cloned().collect()
    }
}

pub fn load_persisted_roots(app: &AppHandle) -> (HashSet<PathBuf>, HashSet<PathBuf>) {
    let mut active = HashSet::new();
    let mut unavailable = HashSet::new();
    if let Ok(app_dir) = app.path().app_data_dir() {
        let file_path = app_dir.join("allowed_roots.json");
        let candidates = [file_path.clone(), file_path.with_extension("tmp")];
        for candidate in &candidates {
            if candidate.exists() {
                if let Ok(data) = std::fs::read_to_string(candidate) {
                    if let Ok(paths) = serde_json::from_str::<Vec<String>>(&data) {
                        for p in paths {
                            let pb = PathBuf::from(p);
                            if let Ok(canonical) = dunce::canonicalize(&pb) {
                                active.insert(canonical);
                            } else {
                                // Unavailable at startup (e.g. disconnected drive), preserve separately
                                unavailable.insert(pb);
                            }
                        }
                        if !active.is_empty() || !unavailable.is_empty() {
                            if candidate != &file_path {
                                let _ = std::fs::rename(candidate, &file_path);
                            }
                            break;
                        }
                    }
                }
            }
        }
    }
    (active, unavailable)
}

pub fn save_persisted_roots(app: &AppHandle, allowed: &AllowedRoots) {
    let Ok(_save) = allowed.persistence.lock() else {
        return;
    };
    if let Ok(app_dir) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&app_dir);
        let file_path = app_dir.join("allowed_roots.json");
        let list: Vec<String> = allowed
            .get_roots()
            .iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect();
        if let Ok(data) = serde_json::to_string(&list) {
            let _ = write_atomic(&file_path, data.as_bytes());
        }
    }
}

pub fn init_allowed_roots(app: &AppHandle) -> AllowedRoots {
    let (active, unavailable) = load_persisted_roots(app);
    AllowedRoots::new(active, unavailable)
}

pub fn clear_allowed_roots(app: &AppHandle) {
    if let Some(allowed) = app.try_state::<AllowedRoots>() {
        allowed.clear();
        save_persisted_roots(app, &allowed);
    }
}
