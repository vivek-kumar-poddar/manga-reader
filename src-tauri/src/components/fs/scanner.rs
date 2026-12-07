use super::types::HEADER_READ_LIMIT;
use std::fs::File;
use std::io::{BufReader, Read, Seek};
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

pub struct ScanHandle {
    pub receiver: tokio::sync::watch::Receiver<bool>,
    pub flag: Arc<AtomicBool>,
}

pub type ActiveScanEntry = (tokio::sync::watch::Sender<bool>, Arc<AtomicBool>);
pub type ActiveScanMap = std::collections::HashMap<String, ActiveScanEntry>;

#[derive(Default)]
pub struct ScanManager {
    active_scans: Mutex<ActiveScanMap>,
}

impl ScanManager {
    pub fn register(&self, id: &str) -> ScanHandle {
        let (tx, rx) = tokio::sync::watch::channel(false);
        let flag = Arc::new(AtomicBool::new(false));
        self.active_scans
            .lock()
            .unwrap()
            .insert(id.to_string(), (tx, Arc::clone(&flag)));
        ScanHandle { receiver: rx, flag }
    }

    pub fn unregister(&self, id: &str) {
        self.active_scans.lock().unwrap().remove(id);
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
