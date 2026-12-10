use super::types::{
    CandidateEntry, HEADER_READ_LIMIT, IGNORED_FOLDER_NAMES, MAX_DEPTH, MAX_SCAN_FILES,
    is_image_file,
};
use std::fs::File;
use std::io::{BufReader, Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;

pub(crate) enum CandidateScanIssue {
    Limit,
    Walk(walkdir::Error),
    Metadata(PathBuf, walkdir::Error),
}

pub(crate) fn ignore_scan_directory(path: &Path) -> bool {
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    name.starts_with('.') || IGNORED_FOLDER_NAMES.contains(&name.as_str())
}

pub(crate) fn collect_image_candidates<T>(
    root: &Path,
    cancel: Option<&AtomicBool>,
    ignore_directory: impl Fn(&Path) -> bool,
    mut convert: impl FnMut(CandidateEntry) -> T,
    mut report: impl FnMut(CandidateScanIssue),
) -> Vec<T> {
    let walker = walkdir::WalkDir::new(root)
        .max_depth(MAX_DEPTH)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            entry.depth() == 0 || !entry.file_type().is_dir() || !ignore_directory(entry.path())
        });
    let mut candidates = Vec::new();
    for entry in walker {
        if cancel.is_some_and(|flag| flag.load(Ordering::Relaxed)) {
            break;
        }
        if candidates.len() >= MAX_SCAN_FILES {
            report(CandidateScanIssue::Limit);
            break;
        }
        let entry = match entry {
            Ok(entry) => entry,
            Err(error) => {
                report(CandidateScanIssue::Walk(error));
                continue;
            }
        };
        let path = entry.path();
        if !entry.file_type().is_file() || !is_image_file(path) {
            continue;
        }
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(error) => {
                report(CandidateScanIssue::Metadata(path.to_path_buf(), error));
                continue;
            }
        };
        let Ok(relative) = path.strip_prefix(root) else {
            continue;
        };
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as f64)
            .unwrap_or(0.0);
        candidates.push(convert(CandidateEntry {
            rel_path: relative.to_string_lossy().replace('\\', "/"),
            abs_path: path.to_path_buf(),
            size: metadata.len(),
            modified,
        }));
    }
    candidates
}

pub struct ScanHandle<'a> {
    manager: &'a ScanManager,
    id: &'a str,
    pub receiver: tokio::sync::watch::Receiver<bool>,
    pub flag: Arc<AtomicBool>,
}

pub(crate) fn scan_cancelled(
    flag: &AtomicBool,
    receiver: &tokio::sync::watch::Receiver<bool>,
) -> bool {
    flag.load(Ordering::Relaxed) || *receiver.borrow()
}

impl ScanHandle<'_> {
    pub(crate) fn is_cancelled(&self) -> bool {
        scan_cancelled(&self.flag, &self.receiver)
    }
}

impl Drop for ScanHandle<'_> {
    fn drop(&mut self) {
        let mut scans = self.manager.active_scans.lock().unwrap();
        if scans
            .get(self.id)
            .is_some_and(|(_, flag)| Arc::ptr_eq(flag, &self.flag))
        {
            scans.remove(self.id);
        }
    }
}

pub type ActiveScanEntry = (tokio::sync::watch::Sender<bool>, Arc<AtomicBool>);
pub type ActiveScanMap = std::collections::HashMap<String, ActiveScanEntry>;

#[derive(Default)]
pub struct ScanManager {
    active_scans: Mutex<ActiveScanMap>,
}

impl ScanManager {
    pub fn register<'a>(&'a self, id: &'a str) -> ScanHandle<'a> {
        let (tx, rx) = tokio::sync::watch::channel(false);
        let flag = Arc::new(AtomicBool::new(false));
        self.active_scans
            .lock()
            .unwrap()
            .insert(id.to_string(), (tx, Arc::clone(&flag)));
        ScanHandle {
            manager: self,
            id,
            receiver: rx,
            flag,
        }
    }

    pub fn cancel(&self, id: &str) -> bool {
        if let Some((tx, flag)) = self.active_scans.lock().unwrap().get(id) {
            flag.store(true, std::sync::atomic::Ordering::Relaxed);
            let _ = tx.send(true);
            true
        } else {
            false
        }
    }

    pub fn is_cancelled(&self, id: &str) -> bool {
        if let Some((_, flag)) = self.active_scans.lock().unwrap().get(id) {
            flag.load(std::sync::atomic::Ordering::Relaxed)
        } else {
            false
        }
    }
}

/// Run a blocking filesystem-only section with lower Windows resource priority.
/// Use the guard on the same worker that performs the reads.
pub fn with_background_io<T>(work: impl FnOnce() -> T) -> T {
    #[cfg(windows)]
    let _priority = windows_priority::BackgroundThread::enter();
    work()
}

#[cfg(windows)]
mod windows_priority {
    use std::ffi::c_void;

    const THREAD_MODE_BACKGROUND_BEGIN: i32 = 0x0001_0000;
    const THREAD_MODE_BACKGROUND_END: i32 = 0x0002_0000;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentThread() -> *mut c_void;
        fn SetThreadPriority(thread: *mut c_void, priority: i32) -> i32;
    }

    pub(super) struct BackgroundThread;

    impl BackgroundThread {
        pub(super) fn enter() -> Option<Self> {
            // Windows restricts background mode to the current thread.
            if unsafe { SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN) } != 0 {
                Some(Self)
            } else {
                None
            }
        }
    }

    impl Drop for BackgroundThread {
        fn drop(&mut self) {
            unsafe { SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_END) };
        }
    }
}

/// Read the common header prefix, then seek on the same file for longer headers.
pub fn parse_image_dimensions(path: &Path) -> (Option<u32>, Option<u32>) {
    let Ok(mut file) = File::open(path) else {
        return (None, None);
    };
    const FAST_HEADER_BYTES: usize = 4096;
    let mut buffer = [0; if FAST_HEADER_BYTES < HEADER_READ_LIMIT {
        FAST_HEADER_BYTES
    } else {
        HEADER_READ_LIMIT
    }];
    let mut total = 0;
    while total < buffer.len() {
        match file.read(&mut buffer[total..]) {
            Ok(0) => break,
            Ok(count) => total += count,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
    let dimensions = imagesize::blob_size(&buffer[..total]).ok().or_else(|| {
        file.rewind().ok()?;
        imagesize::reader_size(BufReader::new(file)).ok()
    });
    if let Some(dim) = dimensions {
        if let (Ok(w), Ok(h)) = (u32::try_from(dim.width), u32::try_from(dim.height)) {
            if w > 0 && h > 0 && u64::from(w) * u64::from(h) < (1u64 << 40) {
                return (Some(w), Some(h));
            }
        }
    }
    (None, None)
}
