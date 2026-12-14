use super::fs::{AllowedRoots, ScanManager, archive, save_persisted_roots};
use crate::indexing::ScanProgress;
use reqwest::{Client, Url};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Duration;
use tauri::{
    AppHandle, Manager,
    ipc::{Channel, Response},
};
use tokio::{fs, sync::Semaphore};

const FEED_BYTES: usize = 4 * 1024 * 1024;
const PAGE_BYTES: usize = 24 * 1024 * 1024;
const BOOK_BYTES: usize = 256 * 1024 * 1024;
const BOOK_PAGES: usize = 1_000;
const PAGE_PIXELS: usize = 16_000_000;
const CANCELLED: &str = "Download cancelled.";
static REQUESTS: Semaphore = Semaphore::const_new(3);
static CLIENT: LazyLock<Result<Client, reqwest::Error>> = LazyLock::new(|| {
    let _ = rustls::crypto::ring::default_provider().install_default();
    Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .build()
});

#[derive(Deserialize)]
pub struct Connection {
    url: String,
    username: String,
    password: String,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Resource {
    Catalog,
    Page,
}

impl Connection {
    fn allows(&self, resource: &str) -> Result<Url, String> {
        let catalog = parse_url(&self.url)?;
        let url = parse_url(resource)?;
        if url.origin() != catalog.origin() {
            return Err("This link points to a different server.".into());
        }
        Ok(url)
    }
}

fn parse_url(value: &str) -> Result<Url, String> {
    if value.len() > 8192 {
        return Err("The server address is too long.".into());
    }
    let url = Url::parse(value).map_err(|_| "Enter a valid OPDS catalog URL.")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err("Use an HTTP or HTTPS address and enter credentials separately.".into());
    }
    Ok(url)
}

fn image_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("webp")
    } else {
        None
    }
}

async fn read_resource(
    connection: &Connection,
    href: &str,
    resource: Resource,
) -> Result<Vec<u8>, String> {
    let url = connection.allows(href)?;
    if connection.username.len() > 1024
        || connection.username.contains(':')
        || connection.password.len() > 4096
    {
        return Err("Invalid server credentials.".into());
    }
    let (limit, accept) = match resource {
        Resource::Catalog => (
            FEED_BYTES,
            "application/atom+xml, application/xml, text/xml",
        ),
        Resource::Page => (PAGE_BYTES, "image/jpeg, image/png, image/gif, image/webp"),
    };
    let _permit = REQUESTS
        .acquire()
        .await
        .map_err(|_| "Network unavailable.")?;
    let client = CLIENT.as_ref().map_err(|_| "Network unavailable.")?;
    let mut request = client.get(url).header(reqwest::header::ACCEPT, accept);
    if !connection.username.is_empty() || !connection.password.is_empty() {
        request = request.basic_auth(&connection.username, Some(&connection.password));
    }
    let mut response = request
        .send()
        .await
        .map_err(|_| "Cannot reach the server.")?;
    let status = response.status();
    if matches!(status.as_u16(), 401 | 403) {
        return Err("The server rejected these credentials.".into());
    }
    if status.is_redirection() {
        return Err("The server redirected this request. Use its direct OPDS URL.".into());
    }
    if !status.is_success() {
        return Err(format!("The server returned HTTP {}.", status.as_u16()));
    }
    if response
        .content_length()
        .is_some_and(|len| len > limit as u64)
    {
        return Err("The server response is too large.".into());
    }
    let mut data = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "The server response was interrupted.")?
    {
        if chunk.len() > limit - data.len() {
            return Err("The server response is too large.".into());
        }
        data.extend_from_slice(&chunk);
    }
    if matches!(resource, Resource::Page) {
        if image_extension(&data).is_none() {
            return Err("The server did not return a supported page image.".into());
        }
        let size =
            imagesize::blob_size(&data).map_err(|_| "The page has unreadable dimensions.")?;
        if size.width == 0
            || size.height == 0
            || size.width.max(size.height) > 32_768
            || size.width.saturating_mul(size.height) > PAGE_PIXELS
        {
            return Err("The page has unsupported image dimensions.".into());
        }
    }
    Ok(data)
}

#[tauri::command]
pub async fn read_opds_resource(
    app: AppHandle,
    connection: Connection,
    href: String,
    resource: Resource,
    job_id: String,
) -> Result<Response, String> {
    let scans = app.state::<ScanManager>();
    let scan = scans.register(&job_id);
    let mut cancelled = scan.receiver.clone();
    tokio::select! {
        biased;
        _ = cancelled.changed() => Err("Request cancelled.".into()),
        result = read_resource(&connection, &href, resource) => result.map(Response::new),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    id: String,
    title: String,
    template: String,
    pages: usize,
}

fn safe_folder_name(title: &str) -> String {
    let name: String = title
        .chars()
        .take(100)
        .map(|ch| {
            if ch.is_control() || r#"<>:"/\|?*"#.contains(ch) {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let name = name.trim_matches(|ch: char| ch == '.' || ch.is_whitespace());
    if crate::validation::validate_relative_path(name).is_ok() && !name.is_empty() {
        name.to_owned()
    } else {
        "Downloaded comic".into()
    }
}

async fn stage_book(
    connection: &Connection,
    book: &Book,
    app_data: &Path,
    mut progress: impl FnMut(ScanProgress) -> Result<(), String>,
) -> Result<PathBuf, String> {
    if !(1..=BOOK_PAGES).contains(&book.pages)
        || book.id.len() > 8192
        || !book.template.contains("{pageNumber}")
    {
        return Err("This chapter cannot be downloaded.".into());
    }
    let first = book
        .template
        .replace("{pageNumber}", "0")
        .replace("{maxWidth}", "2048");
    let origin = connection.allows(&first)?.origin().ascii_serialization();
    let title = safe_folder_name(&book.title);
    let key = format!("opds\n{origin}\n{}\n{}\n{title}", book.id, book.pages);
    let data = dunce::canonicalize(app_data).map_err(storage_error)?;
    let root = data.join(archive::DIRECTORY);
    fs::create_dir_all(&root).await.map_err(storage_error)?;
    if dunce::canonicalize(&root).map_err(storage_error)? != root {
        return Err("The download folder has been moved outside app storage.".into());
    }
    let directory = root.join(format!("{:x}", Sha256::digest(key.as_bytes())));
    let destination = directory.join(&title);
    if !destination.is_dir() {
        let temp = tempfile::tempdir_in(&root).map_err(storage_error)?;
        let folder = temp.path().join(&title);
        fs::create_dir(&folder).await.map_err(storage_error)?;
        let mut total = 0;
        for page in 0..book.pages {
            let href = book
                .template
                .replace("{pageNumber}", &page.to_string())
                .replace("{maxWidth}", "2048");
            let bytes = read_resource(connection, &href, Resource::Page).await?;
            total += bytes.len();
            if total > BOOK_BYTES {
                return Err("The chapter exceeds the 256 MiB download limit.".into());
            }
            let extension = image_extension(&bytes).ok_or("Unsupported page image.")?;
            fs::write(folder.join(format!("{:05}.{extension}", page + 1)), bytes)
                .await
                .map_err(storage_error)?;
            progress(ScanProgress {
                phase: "discover".into(),
                done: page + 1,
                total: book.pages,
                title: title.clone(),
            })?;
        }
        // The completed directory becomes visible in one operation.
        if std::fs::rename(temp.path(), &directory).is_err() && !destination.is_dir() {
            return Err("Could not save the downloaded chapter.".into());
        }
    }
    if dunce::canonicalize(&destination).map_err(storage_error)? != destination {
        return Err("The downloaded chapter has been moved outside app storage.".into());
    }
    Ok(destination)
}

#[tauri::command]
pub async fn stage_opds_book(
    app: AppHandle,
    connection: Connection,
    book: Book,
    job_id: String,
    on_progress: Channel<ScanProgress>,
) -> Result<String, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|_| "Manga storage is unavailable.")?;
    let scans = app.state::<ScanManager>();
    let scan = scans.register(&job_id);
    let mut cancelled = scan.receiver.clone();
    let download = stage_book(&connection, &book, &app_data, |update| {
        if scan.is_cancelled() {
            return Err(CANCELLED.into());
        }
        on_progress.send(update).map_err(|_| CANCELLED.into())
    });
    let destination = tokio::select! {
        biased;
        _ = cancelled.changed() => return Err(CANCELLED.into()),
        result = download => result?,
    };
    let allowed = app.state::<AllowedRoots>();
    allowed.add_root(destination.clone());
    save_persisted_roots(&app, &allowed);
    Ok(destination.to_string_lossy().into_owned())
}

fn storage_error(_: std::io::Error) -> String {
    "Could not save the downloaded chapter.".into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
    };

    #[tokio::test]
    async fn catalog_get_uses_basic_auth_and_stops_at_redirects() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/catalog", server.local_addr().unwrap());
        let connection = Connection {
            url: url.clone(),
            username: "reader".into(),
            password: "password".into(),
        };
        let fixture = std::thread::spawn(move || {
            for response in [
                "HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nfeed",
                "HTTP/1.1 302 Found\r\nLocation: /other\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            ] {
                let (stream, _) = server.accept().unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut stream = BufReader::new(stream);
                let headers: Vec<_> = (&mut stream)
                    .lines()
                    .map(Result::unwrap)
                    .take_while(|line| !line.is_empty())
                    .collect();
                assert_eq!(headers[0], "GET /catalog HTTP/1.1");
                assert!(headers.iter().any(|line| {
                    line.to_ascii_lowercase()
                        .starts_with("authorization: basic ")
                        && line.ends_with("cmVhZGVyOnBhc3N3b3Jk")
                }));
                stream.get_mut().write_all(response.as_bytes()).unwrap();
            }
        });
        assert_eq!(
            read_resource(&connection, &url, Resource::Catalog)
                .await
                .unwrap(),
            b"feed"
        );
        assert!(
            read_resource(&connection, &url, Resource::Catalog)
                .await
                .unwrap_err()
                .contains("redirected")
        );
        fixture.join().unwrap();
    }

    #[test]
    fn catalog_links_are_bound_to_origin() {
        let connection = Connection {
            url: "https://comics.example:8443/opds".into(),
            username: String::new(),
            password: String::new(),
        };
        assert!(
            connection
                .allows("https://comics.example:8443/page/0")
                .is_ok()
        );
        for url in [
            "http://comics.example:8443/page",
            "https://comics.example/page",
            "https://other.example:8443/page",
            "https://user@comics.example:8443/page",
            "file:///page",
        ] {
            assert!(connection.allows(url).is_err(), "{url}");
        }
    }

    #[tokio::test]
    async fn complete_download_is_published_and_failed_download_leaves_no_copy() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgb8(2, 3)
            .write_to(&mut png, image::ImageFormat::Png)
            .unwrap();
        let png = png.into_inner();
        let fixture = std::thread::spawn(move || {
            for (page, succeeds) in [(0, true), (1, false), (0, true), (1, true)] {
                let (stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut stream = BufReader::new(stream);
                let request: Vec<_> = (&mut stream)
                    .lines()
                    .map(Result::unwrap)
                    .take_while(|line| !line.is_empty())
                    .collect();
                assert_eq!(request[0], format!("GET /page/{page} HTTP/1.1"));
                let stream = stream.get_mut();
                if succeeds {
                    write!(
                        stream,
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        png.len()
                    )
                    .unwrap();
                    stream.write_all(&png).unwrap();
                } else {
                    stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
                }
            }
        });
        let connection = Connection {
            url: format!("{origin}/opds"),
            username: String::new(),
            password: String::new(),
        };
        let book = Book {
            id: "book-1".into(),
            title: "Series: Chapter 1".into(),
            template: format!("{origin}/page/{{pageNumber}}"),
            pages: 2,
        };
        let data = tempfile::tempdir().unwrap();
        assert!(
            stage_book(&connection, &book, data.path(), |_| Ok(()))
                .await
                .is_err()
        );
        assert_eq!(
            std::fs::read_dir(data.path().join(archive::DIRECTORY))
                .unwrap()
                .count(),
            0
        );
        let mut progress = Vec::new();
        let path = stage_book(&connection, &book, data.path(), |update| {
            progress.push((update.done, update.total));
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(progress, [(1, 2), (2, 2)]);
        assert!(path.join("00001.png").is_file());
        assert!(path.join("00002.png").is_file());
        assert_eq!(
            stage_book(&connection, &book, data.path(), |_| panic!(
                "copy is already complete"
            ))
            .await
            .unwrap(),
            path
        );
        fixture.join().unwrap();
    }
}
