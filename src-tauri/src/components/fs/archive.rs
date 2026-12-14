use super::{AllowedRoots, FsError, MAX_FILE_READ_BYTES, MAX_SCAN_FILES, ScanManager};
use crate::indexing::ScanProgress;
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Instant, UNIX_EPOCH};
use tauri::{AppHandle, Manager, ipc::Channel};
use tauri_plugin_dialog::DialogExt;
use zip::ZipArchive;

pub(crate) const DIRECTORY: &str = "comic-archives";
const MAX_ARCHIVE_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_DIRECTORY_BYTES: u32 = 32 * 1024 * 1024;
#[cfg(windows)]
const MAX_PDF_PAGES: u32 = 1_000;

fn io_error(error: impl std::fmt::Display) -> FsError {
    FsError::Io(error.to_string())
}

fn check_cancel(cancel: &AtomicBool) -> Result<(), FsError> {
    if cancel.load(Ordering::Relaxed) {
        Err(FsError::Cancelled)
    } else {
        Ok(())
    }
}

fn validate_zip_directory(file: &mut File, len: u64) -> Result<(), FsError> {
    // Inspect the end record before the ZIP parser allocates central-directory entries.
    const END_RECORD_BYTES: usize = 22;
    let size = len.min(u16::MAX as u64 + END_RECORD_BYTES as u64) as usize;
    file.seek(SeekFrom::End(-(size as i64))).map_err(io_error)?;
    let mut tail = vec![0; size];
    file.read_exact(&mut tail).map_err(io_error)?;
    let (offset, end) = tail
        .windows(END_RECORD_BYTES)
        .enumerate()
        .rev()
        .find(|(offset, record)| {
            record.starts_with(b"PK\x05\x06")
                && offset + END_RECORD_BYTES + u16::from_le_bytes([record[20], record[21]]) as usize
                    == size
        })
        .ok_or_else(|| FsError::Io("This file does not contain a ZIP directory.".into()))?;
    let directory_bytes = u32::from_le_bytes(end[12..16].try_into().unwrap());
    let directory_offset = u32::from_le_bytes(end[16..20].try_into().unwrap());
    let directory_end = len - size as u64 + offset as u64;
    if directory_bytes > MAX_DIRECTORY_BYTES
        || u64::from(directory_bytes) + u64::from(directory_offset) > directory_end
    {
        return Err(FsError::TooLarge(
            "ZIP directory is too large or unsupported.".into(),
        ));
    }
    file.rewind().map_err(io_error)
}

fn unpack_images(
    archive: &mut ZipArchive<impl Read + Seek>,
    destination: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(usize, usize) -> Result<(), FsError>,
) -> Result<(), FsError> {
    let entries = archive.len();
    if entries > MAX_SCAN_FILES {
        return Err(FsError::TooLarge(
            "Archive contains too many entries.".into(),
        ));
    }
    if archive.metadata().has_duplicate_names() {
        return Err(FsError::Io(
            "Archive contains conflicting entry names.".into(),
        ));
    }
    let mut files = 0;
    let mut total_bytes = 0;
    let mut buffer = vec![0; 64 * 1024];
    for index in 0..entries {
        check_cancel(cancel)?;
        let name = archive
            .name_for_index(index)
            .transpose()
            .map_err(io_error)?;
        let Some(name) = name else { continue };
        let name = name.replace('\\', "/");
        if name.ends_with('/') || !super::is_image_file(Path::new(&name)) {
            continue;
        }
        let relative = crate::validation::validate_relative_path(&name).map_err(io_error)?;
        if relative.split('/').any(|segment| segment.starts_with('.'))
            || Path::new(&relative)
                .ancestors()
                .skip(1)
                .take_while(|parent| !parent.as_os_str().is_empty())
                .any(super::is_ignored_directory)
        {
            continue;
        }
        let mut image = archive.by_index(index).map_err(io_error)?;
        if !image.is_file() || image.is_symlink() {
            continue;
        }
        let size = image.size();
        if size > MAX_FILE_READ_BYTES || size > MAX_ARCHIVE_BYTES - total_bytes {
            return Err(FsError::TooLarge(
                "Archive image data exceeds the import limit.".into(),
            ));
        }
        let target = destination.join(relative);
        fs::create_dir_all(target.parent().unwrap()).map_err(io_error)?;
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(target)
            .map_err(io_error)?;
        let mut bytes = 0;
        loop {
            check_cancel(cancel)?;
            let count = image.read(&mut buffer).map_err(io_error)?;
            if count == 0 {
                break;
            }
            bytes += count as u64;
            if bytes > size {
                return Err(FsError::TooLarge(
                    "ZIP entry exceeded its declared size.".into(),
                ));
            }
            output.write_all(&buffer[..count]).map_err(io_error)?;
        }
        if bytes != size {
            return Err(FsError::Io("An image in the archive is incomplete.".into()));
        }
        total_bytes += bytes;
        files += 1;
        progress(files, entries)?;
    }
    if files == 0 {
        return Err(FsError::NotFound(
            "No supported images in this archive.".into(),
        ));
    }
    Ok(())
}

fn stage_archive(
    path: &Path,
    root: &Path,
    cancel: &AtomicBool,
    progress: impl FnMut(usize, usize) -> Result<(), FsError>,
) -> Result<PathBuf, FsError> {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    let pdf = cfg!(windows) && extension.eq_ignore_ascii_case("pdf");
    if !pdf && !extension.eq_ignore_ascii_case("cbz") && !extension.eq_ignore_ascii_case("zip") {
        return Err(FsError::ForbiddenExt(
            "Drop a CBZ, ZIP, or PDF file.".into(),
        ));
    }
    let path = dunce::canonicalize(path).map_err(io_error)?;
    let mut file = File::open(&path).map_err(io_error)?;
    let metadata = file.metadata().map_err(io_error)?;
    let file_limit = if pdf {
        MAX_FILE_READ_BYTES
    } else {
        MAX_ARCHIVE_BYTES
    };
    if !metadata.is_file() || metadata.len() > file_limit {
        return Err(FsError::TooLarge(format!(
            "Comic file must be under {} MiB.",
            file_limit / (1024 * 1024)
        )));
    }
    let modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |duration| duration.as_nanos());
    let key = format!("{}:{}:{modified}", path.display(), metadata.len());
    let directory = root.join(format!("{:x}", Sha256::digest(key.as_bytes())));
    let title = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .filter(|name| {
            !name.starts_with('.') && crate::validation::validate_relative_path(name).is_ok()
        })
        .unwrap_or("Comic archive");
    let destination = directory.join(title);
    check_cancel(cancel)?;
    if destination.is_dir() {
        return Ok(destination);
    }
    fs::create_dir_all(root).map_err(io_error)?;
    let temporary = tempfile::tempdir_in(root).map_err(io_error)?;
    let unpacked = temporary.path().join(title);
    fs::create_dir(&unpacked).map_err(io_error)?;
    #[cfg(windows)]
    if pdf {
        let copy = temporary.path().join("source.pdf");
        let mut output = File::create(&copy).map_err(io_error)?;
        let copied =
            std::io::copy(&mut (&mut file).take(file_limit + 1), &mut output).map_err(io_error)?;
        drop(output);
        if copied > file_limit {
            return Err(FsError::TooLarge("PDF exceeds the import limit.".into()));
        }
        render_pdf(&copy, &unpacked, cancel, progress)?;
        fs::remove_file(copy).map_err(io_error)?;
    } else {
        unpack_zip(file, metadata.len(), &unpacked, cancel, progress)?;
    }
    #[cfg(not(windows))]
    unpack_zip(file, metadata.len(), &unpacked, cancel, progress)?;
    check_cancel(cancel)?;
    if let Err(error) = fs::rename(temporary.path(), &directory)
        && !destination.is_dir()
    {
        return Err(io_error(error));
    }
    Ok(destination)
}

fn unpack_zip(
    mut file: File,
    length: u64,
    destination: &Path,
    cancel: &AtomicBool,
    progress: impl FnMut(usize, usize) -> Result<(), FsError>,
) -> Result<(), FsError> {
    validate_zip_directory(&mut file, length)?;
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(io_error)?;
    unpack_images(&mut zip, destination, cancel, progress)
}

#[cfg(windows)]
fn render_pdf(
    source: &Path,
    destination: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(usize, usize) -> Result<(), FsError>,
) -> Result<(), FsError> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
    use windows::Graphics::Imaging::BitmapEncoder;
    use windows::Storage::Streams::FileRandomAccessStream;
    use windows::Storage::{FileAccessMode, StorageFile};
    use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize};
    use windows::core::HSTRING;

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { RoUninitialize() };
        }
    }
    check_cancel(cancel)?;
    unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(io_error)?;
    let _apartment = Apartment;
    let win_path =
        |path: &Path| HSTRING::from_wide(&path.as_os_str().encode_wide().collect::<Vec<_>>());
    let input = StorageFile::GetFileFromPathAsync(&win_path(source))
        .and_then(|operation| operation.join())
        .map_err(io_error)?;
    let pdf = PdfDocument::LoadFromFileAsync(&input)
        .and_then(|operation| operation.join())
        .map_err(io_error)?;
    let count = pdf.PageCount().map_err(io_error)?;
    if count == 0 || count > MAX_PDF_PAGES {
        return Err(FsError::TooLarge(format!(
            "PDFs must contain 1–{MAX_PDF_PAGES} pages."
        )));
    }
    let encoder = BitmapEncoder::PngEncoderId().map_err(io_error)?;
    let mut total_bytes = 0;
    for index in 0..count {
        check_cancel(cancel)?;
        let page = pdf.GetPage(index).map_err(io_error)?;
        let size = page.Size().map_err(io_error)?;
        if !size.Width.is_finite()
            || !size.Height.is_finite()
            || size.Width <= 0.0
            || size.Height <= 0.0
        {
            return Err(FsError::Io("Invalid PDF page dimensions.".into()));
        }
        let scale = (1600.0 / size.Width).min(2200.0 / size.Height).min(3.0);
        let options = PdfPageRenderOptions::new().map_err(io_error)?;
        options
            .SetDestinationWidth((size.Width * scale).round().max(1.0) as u32)
            .map_err(io_error)?;
        options
            .SetDestinationHeight((size.Height * scale).round().max(1.0) as u32)
            .map_err(io_error)?;
        options.SetBitmapEncoderId(encoder).map_err(io_error)?;
        let path = destination.join(format!("{:04}.png", index + 1));
        File::create(&path).map_err(io_error)?;
        let stream = FileRandomAccessStream::OpenAsync(&win_path(&path), FileAccessMode::ReadWrite)
            .and_then(|operation| operation.join())
            .map_err(io_error)?;
        page.RenderWithOptionsToStreamAsync(&stream, &options)
            .and_then(|operation| operation.join())
            .map_err(io_error)?;
        let bytes = stream.Size().map_err(io_error)?;
        if bytes == 0 || bytes > MAX_FILE_READ_BYTES || bytes > MAX_ARCHIVE_BYTES - total_bytes {
            return Err(FsError::TooLarge(
                "Rendered PDF pages exceed the app storage limit.".into(),
            ));
        }
        total_bytes += bytes;
        stream.Close().map_err(io_error)?;
        page.Close().map_err(io_error)?;
        progress((index + 1) as usize, count as usize)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn stage_comic_archive(
    app: AppHandle,
    archive_path: Option<String>,
    job_id: Option<String>,
    on_progress: Channel<ScanProgress>,
) -> Result<Option<String>, FsError> {
    let scans = app.state::<ScanManager>();
    let scan = job_id.as_deref().map(|id| scans.register(id));
    let cancel = scan
        .as_ref()
        .map(|scan| scan.flag.clone())
        .unwrap_or_default();
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let allowed = app.state::<AllowedRoots>();
        let path = match archive_path {
            Some(path) => {
                let path = PathBuf::from(path);
                if !allowed.is_allowed(&path) {
                    return Err(FsError::PathNotAllowed(
                        "Select or drop the archive first.".into(),
                    ));
                }
                path
            }
            None => {
                let Some(file) = app
                    .dialog()
                    .file()
                    .add_filter("Comic archives", &["cbz", "zip"])
                    .blocking_pick_file()
                else {
                    return Ok(None);
                };
                file.into_path().map_err(io_error)?
            }
        };
        let root = app.path().app_data_dir().map_err(io_error)?.join(DIRECTORY);
        let mut last = Instant::now();
        let destination = stage_archive(&path, &root, &cancel, |done, total| {
            if last.elapsed().as_millis() >= 80 {
                last = Instant::now();
                on_progress
                    .send(ScanProgress {
                        phase: "discover".into(),
                        done,
                        total,
                        title: "Opening archive".into(),
                    })
                    .map_err(|_| FsError::Cancelled)?;
            }
            Ok(())
        })?;
        check_cancel(&cancel)?;
        allowed.add_root(destination.clone());
        super::save_persisted_roots(&app, &allowed);
        Ok(Some(destination.to_string_lossy().into_owned()))
    })
    .await
    .map_err(io_error)?
}

pub(crate) fn clear_managed_archives(app: &AppHandle) {
    if let Ok(data) = app
        .path()
        .app_data_dir()
        .and_then(|path| dunce::canonicalize(path).map_err(Into::into))
        && let Ok(archive) = dunce::canonicalize(data.join(DIRECTORY))
        && archive == data.join(DIRECTORY)
    {
        let _ = fs::remove_dir_all(archive);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::write::SimpleFileOptions;

    #[cfg(windows)]
    #[test]
    fn pdf_stages_a_rendered_page_without_retaining_the_source_copy() {
        let workspace = tempfile::tempdir().unwrap();
        let source = workspace.path().join("Example.pdf");
        let storage = workspace.path().join("copies");
        let mut pdf = b"%PDF-1.4\n".to_vec();
        let objects = [
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 144 216] >>",
        ];
        let mut offsets = Vec::new();
        for (index, object) in objects.iter().enumerate() {
            offsets.push(pdf.len());
            writeln!(pdf, "{} 0 obj\n{object}\nendobj", index + 1).unwrap();
        }
        let xref = pdf.len();
        writeln!(pdf, "xref\n0 4\n0000000000 65535 f ").unwrap();
        for offset in offsets {
            writeln!(pdf, "{offset:010} 00000 n ").unwrap();
        }
        writeln!(
            pdf,
            "trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF"
        )
        .unwrap();
        fs::write(&source, &pdf).unwrap();

        let root = stage_archive(&source, &storage, &AtomicBool::new(false), |done, total| {
            assert_eq!((done, total), (1, 1));
            Ok(())
        })
        .unwrap();
        let image = image::open(root.join("0001.png")).unwrap();
        assert!(image.width() > 0 && image.height() > image.width());
        assert_eq!(fs::read(&source).unwrap(), pdf);
        assert!(!root.parent().unwrap().join("source.pdf").exists());
    }

    fn write_archive(path: &Path, name: &str) {
        let mut archive = zip::ZipWriter::new(File::create(path).unwrap());
        archive
            .start_file(
                name,
                SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated),
            )
            .unwrap();
        archive.write_all(b"page image bytes").unwrap();
        archive
            .start_file("ComicInfo.xml", SimpleFileOptions::default())
            .unwrap();
        archive.write_all(b"<ComicInfo/>").unwrap();
        archive.finish().unwrap();
    }

    #[test]
    fn archive_stages_images_only_and_reuses_the_published_folder() {
        let workspace = tempfile::tempdir().unwrap();
        let source = workspace.path().join("My Comic.cbz");
        let storage = workspace.path().join("copies");
        write_archive(&source, "Chapter 001/001.jpg");
        let cancel = AtomicBool::new(false);
        let root = stage_archive(&source, &storage, &cancel, |_, _| Ok(())).unwrap();
        assert_eq!(root.file_name().unwrap(), "My Comic");
        assert_eq!(
            fs::read(root.join("Chapter 001/001.jpg")).unwrap(),
            b"page image bytes"
        );
        assert!(!root.join("ComicInfo.xml").exists());
        assert_eq!(
            stage_archive(&source, &storage, &cancel, |_, _| panic!(
                "must reuse the copy"
            ))
            .unwrap(),
            root
        );
    }

    #[test]
    fn rejected_or_cancelled_archive_does_not_publish_a_folder() {
        let workspace = tempfile::tempdir().unwrap();
        let source = workspace.path().join("Rejected.zip");
        let storage = workspace.path().join("copies");
        write_archive(&source, "../invalid.jpg");
        let cancel = AtomicBool::new(false);
        assert!(stage_archive(&source, &storage, &cancel, |_, _| Ok(())).is_err());
        assert_eq!(fs::read_dir(&storage).unwrap().count(), 0);

        write_archive(&source, "001.jpg");
        let result = stage_archive(&source, &storage, &cancel, |_, _| {
            cancel.store(true, Ordering::Relaxed);
            Ok(())
        });
        assert!(matches!(result, Err(FsError::Cancelled)));
        assert_eq!(fs::read_dir(&storage).unwrap().count(), 0);
    }
}
