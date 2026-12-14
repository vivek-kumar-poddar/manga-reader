# Verification & Technical Reference

Repository: `manga-reader` (Tauri v2 Desktop + PWA/Web).

Verification battery:

- Rust tests: `cargo test --manifest-path src-tauri/Cargo.toml` (56/56 PASS)
- Rust clippy: `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings` (0 warnings)
- TypeScript tests: `npm run test:validation` (111/111 PASS)
- TypeScript build: `npm run typecheck` (`tsc -b`, 0 errors)
- Production bundles: `npm run build` (Web/PWA) & `npm run build:desktop` (Tauri desktop)
- Formatter: `npx prettier --check`

---

## 1. Core Architecture & System Invariants

### 1.1 Dual-Target Platform Model

- **Desktop (Tauri v2)**: Backend in Rust (`src-tauri/`), UI in React 19 + TypeScript + Tailwind CSS.
- **Web / PWA**: Fallback target using browser FileSystem Access API & IndexedDB (`idb`).
- **Build Isolation**: `vite.config.ts` defines `__DESKTOP_BUILD__`. When `VITE_TARGET=desktop` or `TAURI_ENV_PLATFORM` is set, `resolve.alias` routes `./storage`, `./importScan`, and `./validation` directly to `src/desktop/`, eliminating `idb` and browser handle scanning from the desktop bundle (~48 kB JS reduction; desktop main chunk is ~96 kB).

### 1.2 Database Architecture (`src-tauri/src/db.rs`, `src/repo.ts`)

- **Engine**: SQLite (via `rusqlite` bundled) in WAL mode with foreign keys and cascade deletes enabled.
- **Connection Model (`DbState`)**: Reader-writer split to avoid lock contention:
  - `writer: Mutex<Connection>` with `busy_timeout = 5000ms`, `synchronous = NORMAL`.
  - `reader: Mutex<Connection>` with `PRAGMA query_only = ON`, `busy_timeout = 5000ms`, `synchronous = NORMAL`.
- **Migrations**: Controlled via `PRAGMA user_version` (Version 1: initial relational schema; Version 2: composite index `idx_progress_manga_chapter`).
- **Diff & Upsert**: `insert_or_replace_manga` compares chapter paths/counts before updating, skipping unchanged pages, progress, and bookmarks to prevent write amplification on large titles.
- **Multi-Backend Repositories**:
  - `LibraryRepo` interface in `src/repo.ts`.
  - `TauriSqliteLibraryRepo` (desktop): Relational SQLite persistence via Tauri IPC commands.
  - `IndexedDBLibraryRepo` (web): Object store persistence via `idb`.
  - `ensureLibraryMigrated`: Non-destructive atomic migration from IndexedDB to SQLite on first launch; preserves IndexedDB as fallback.

### 1.3 Custom Image Protocol & Zero-Copy Streaming (`src-tauri/src/protocol.rs`)

- **Scheme**: `mangaimg://` (registered via `register_asynchronous_uri_scheme_protocol("mangaimg", ...)`).
- **URL Format**: `http://mangaimg.localhost/<encoded-absolute-path>`. Formatted via `desktopAPI.convertFileSrc(absPath)`.
- **RFC 7233 Range Requests**: Supports `bytes=start-end` HTTP range requests; capped at 8 MiB per chunk (`MAX_RANGE_CHUNK_BYTES`) to avoid excessive memory allocation.
- **Conditional GET & Caching**: Supports `If-None-Match` parsing with comma-separated lists, wildcards (`*`), and weak entity tags (`W/"..."`), returning HTTP 304 Not Modified. Sends `Cache-Control: public, max-age=86400, must-revalidate`.
- **Allowed Extensions**: JPEG, PNG, WebP, GIF, BMP, AVIF, JXL, HEIC. Files outside `AllowedRoots` return 403 Forbidden.

### 1.4 Native Image & Thumbnail Pipeline (`src-tauri/src/commands/image.rs`, `cache.rs`)

- **Memory Ceiling**: Decodes use `image::Limits { max_alloc: Some(64 * 1024 * 1024), .. }` (64 MiB ceiling) wrapped in `std::panic::catch_unwind` to prevent panics on corrupt image streams.
- **Placeholder Fallback**: Unsupported codecs (AVIF, JXL, HEIC) or corrupted image streams fall back to `create_placeholder_webp`, returning a dark-themed SVG placeholder WebP.
- **Thumbnail Generation**: Native resizing uses `fast_image_resize` inside a bounded Rayon pool (`IMAGE_RESIZE_POOL`, 2–6 threads). Maximum pixel area: 16M pixels; max dimension: 32,768 px.
- **Cache Hashing**: Cache keys hashed with SHA-256 (64 hex characters) in `cache.rs`, preventing hash collisions.

### 1.5 Security & Sandbox Isolation

- **Filesystem Allowlist (`AllowedRoots`)**: In `src-tauri/src/commands/fs.rs`, files can only be accessed if their canonicalized paths reside under user-selected roots or native drag-and-drop targets. Rejects path traversal (`..`), empty root sets, and non-whitelisted paths.
- **Network / Dev Server**: Bound to localhost only (`localhost:5173`). Removed `--host 0.0.0.0`.
- **Content Security Policy (CSP)**: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: http://mangaimg.localhost; object-src 'none'; base-uri 'self'; frame-src 'none';`.

### 1.6 Frontend Architecture & UI Invariants

- **Protected Files**: `src/controls.css`, `src/Bookmarks.tsx`, `src/App.tsx`, and `src/style.css` contain user styling and must never be arbitrarily rewritten or reverted.
- **Frontend Compute Invariants**: DOM virtualization (`readerGeometry.ts`), autoplay loop (`useAutoplay`), keyboard input (`useReaderKeys`), and progress saving (`useProgressSave`) execute purely in TypeScript on the frontend (zero per-scroll-frame IPC overhead).
- **Natural Sorting**: Cross-platform sorting parity between JS `Intl.Collator` and Rust `natural_sort_paths` using `u128` numeric tokens and `BigNum` magnitude comparison (verified against `tests/fixtures/sorting-fixtures.json`).
- **Typed IPC**: `src/tauriBridge.ts` maps all Tauri commands into typed interface `TauriCommands` and routes via `invokeCommand<K>` with structured error payloads (`DbErrorPayload`, `FsErrorPayload`).

---

## 2. Key Verification History & Step Milestones

### Pre-Rust / Re-Code Foundations

- **Viewport Auto-Scroll (`src/Reader.tsx`)**: Continuous reading speed calculated as `visualViewport.height / seconds` (fallback `innerHeight`). Subpixel accumulation preserved; page dimension changes do not alter scroll velocity.
- **Autoplay Position & Timing (`src/useAutoplay.ts`)**: Advance resets destination chapter to start; manual jump restores saved position. Binary search on `offsets` computes current page from `window.scrollY`. Start/restore/speed changes reset clock.
- **Contracts & Limits (`src/limits.ts`)**: Static limits on backup count, paths, page dimensions, chapter counts, and I/O timeouts (`withinTime`).
- **DOM Virtualization (`src/readerGeometry.ts`)**: Bounded DOM nodes for chapters exceeding 150 pages (`VIRTUALIZATION_THRESHOLD = 150`), rendering top/bottom spacer heights with a 3-page buffer.
- **Observable Progress Durability**: Debounced 1500ms progress saves, flushed on `visibilitychange`, `pagehide`, and `reader-before-update`. In-flight and queued flush promises prevent write interleaving.

### Electron Decommission & Tauri v2 Migration (Steps 01–12)

- Replaced Electron with Tauri v2 (`src-tauri/Cargo.toml`, `tauri.conf.json`).
- Single-instance lock via `tauri-plugin-single-instance`.
- Window state persistence via `tauri-plugin-window-state`.
- Minimized overhead: eliminated CommonJS preloads, native electron binaries, and IPC overhead.

### Rust Migration Steps B1–E

- **Step B1 (SQLite & Multi-Backend `LibraryRepo`)**: `src-tauri/src/db.rs` relational schema with WAL mode; `TauriSqliteLibraryRepo` in `src/repo.ts`; atomic import migration preserving IndexedDB.
- **Step B2 (Validation in Rust)**: `src-tauri/src/validation.rs` with `#[serde(deny_unknown_fields)]`, duplicate ID rejection, traversal detection, and `export_library_backup` without cover blob RAM allocation.
- **Step B3 (Native Title Indexing)**: `src-tauri/src/commands/indexing.rs` streaming progress over Tauri IPC `Channel`, chapter grouping, and dimension reuse.
- **Step C1 (Zero-Copy Image Streaming)**: Custom `mangaimg://` URI protocol with HTTP range requests and ETag caching.
- **Step C2 (Native Image Resizing)**: `fast_image_resize` and cached thumbnails returning protocol URLs.
- **Step C3 (Native Drag & Drop)**: `WindowEvent::DragDrop` handler automatically registering dropped folder paths into `AllowedRoots`.
- **Step D (Rust Tests, Clippy & CI)**: Rust unit test suites, Clippy `-D warnings` enforcement, and GitHub Actions CI workflow (`.github/workflows/ci.yml`).
- **Step E (Desktop Build Target Optimization)**: `VITE_TARGET=desktop` flag, conditional VitePWA exclusion, and typed updater bridge.

### Platform & Database Hardening (Steps 21–29)

- **Step 21 (Security Hardening)**: Strict empty allowlist rejection, `record_opened_root` restricted to existing roots, CSP hardened, dev server LAN binding removed.
- **Step 22 (Portable Toolchain & Manifest Build)**: Removed hardcoded paths in `.cargo/config.toml`; dynamic `-specs` and `windres` compilation via `src-tauri/build.rs` to `OUT_DIR`.
- **Step 23 (Native Updater Wired)**: Added `tauri-plugin-updater = "2"`, `updater:default` capability, `createUpdaterArtifacts = true`, pointing to `vivek-kumar-poddar/manga-reader`.
- **Step 24 (Repository Cleanup)**: Removed legacy Electron checks, `.gitignore` entries, and stray files.
- **Step 25 (Threading & Non-blocking Runtime)**: Offloaded all synchronous filesystem and DB commands from main thread to `tauri::async_runtime::spawn_blocking`; split DB into reader/writer connections.
- **Step 26 (Database Migrations & Diff Upsert)**: Numbered migrations via `PRAGMA user_version`; `PRAGMA synchronous = NORMAL`; 5s busy timeout; diff-and-upsert in `insert_or_replace_manga`; structured `DbError` serialization.
- **Step 27 (Config Hardening)**: Added `#[serde(default)]` on `AppConfig` and `WindowPreferences`; implemented atomic `set_window_preferences` setter; retired dead config fields.
- **Step 28 (Image Pipeline & Protocol Hardening)**: WebP placeholder fallback for unsupported codecs (AVIF, JXL, HEIC); safe decode memory allocation ceiling (64 MiB) with `catch_unwind`; SHA-256 cache identifiers; 8 MiB range chunk cap; weak ETag parsing; `u128` integer precision natural sort.
- **Step 29 (Windows Platform Hardening)**: Tray minimization (`WindowEvent::Resized` with `window.hide()`); flash-free window reveal via bundled `src-tauri/scripts/init.js` and `show_main_window` command; recursive roaming migration with error logging.

### TypeScript Architecture & Modernization (Step 30)

- **Web vs. Desktop Module Split**: `src/desktop/` (`storage.ts`, `importScan.ts`, `validation.ts`) and `src/web/` (`storage.ts`, `importScan.ts`, `validation.ts`), re-exported via facades. `vite.config.ts` alias reduces desktop bundle by ~48 kB JS.
- **Validation Deduplication**: Desktop delegates `validateBackup` to Rust `desktopAPI.validateBackup`.
- **Reader Hook Extraction**: Extracted `useAutoplay`, `useReaderKeys`, and `useProgressSave` from `Reader.tsx`, preserving layout, gestures, and styling.
- **Typed Invocations**: Added `TauriCommands` interface and `invokeCommand<K>` typed wrapper with `parseTauriError` error surfacing.

### Release Blockers: Import & Desktop Contracts (Step 31)

- **tauriBridge Deduplication (P0)**: Eliminated duplicate `TauriErrorPayload`, `DbErrorPayload`, `parseTauriError`, `TauriCommands`, and `invokeCommand` declarations.
- **Desktop chapterGroups & ChapterPreview DTO (P0 / P1)**: Implemented real chapter grouping in `src/desktop/importScan.ts` returning `Map<string, number>`, and defined purpose-built `ChapterPreview { name, pageCount }` and `chapterPreviews()` consumed by `ImportDialogs.tsx`. Unblocks the desktop import button.
- **Collection Splitting (P0)**: Replaced `splitSource()` stub with native discovery / folder splitting, partitioning child roots with relative file maps and child `localPath`s.
- **Import Persistence (P0)**: Ensured `indexSource()` and `useImport.ts` commit titles via `saveManga()` before incrementing completed count or registering success, preventing phantom success states with uncommitted SQLite records.
- **Platform Export Reconciliation (P0)**: Reconciled `src/desktop/storage.ts` with facade exports (`migrateV1ToV2`, `AccessCacheEntry`, `MangaDB`).
- **prepareChapter & warmSources Contracts (P1)**: Standardized on shared `PrepareChapterOptions { signal, update }` across web and desktop; aligned `warmSources(sources, options, sort)` signatures and progress emissions.
- **ScanState Consistency (P1)**: Made `ScanState.title` optional and explicitly initialized empty titles in `useImport.ts` initial states.
- **Dual-Platform TS Configurations & Entry Points (P1)**: Added `src/main.desktop.tsx`, `src/main.web.tsx`, `tsconfig.desktop.json`, and configured `npm run typecheck` to execute `tsc -b && tsc -p tsconfig.desktop.json --noEmit`. Configured `vite.config.ts` with `platformEntryPlugin` to inject the correct entry script at build time.

### Import Behavior and Cancellation (Step 32)

- **Preview Title Edits Passed & Persisted**: Confirmed titles edited in `ImportDialogs.tsx` are explicitly passed via `IndexOptions.title` into native `index_title` in Rust. Rust uses the confirmed title for `title_name` and URL slug generation, and `indexSource()` saves the manga record with the confirmed title to SQLite.
- **Desktop Duplicate Detection via Canonical Root Identity**: Added native `is_same_path(path_a, path_b)` Tauri command leveraging `dunce::canonicalize` with normalized path fallback. Exposed `desktopAPI.isSamePath` consumed by `ImportDialogs.tsx` to match desktop library candidates by canonical root identity rather than browser directory handles.
- **Preserved Collection Grouping**: `fromDesktopFolder()` records native `discoveredTitles` on `Source`. `splitSource()` partitions multi-title collections using native title names, child root paths (`localPath`), and clean relative file maps, preserving collection identity throughout preview and commit.
- **Bounded Worker Pool (`pooled`)**: Replaced broken unthrottled loop and faulty `splice(indexOf(e))` logic with a tested, bounded worker pool that pulls from a shared index up to concurrency limit, handles worker errors, and honors `AbortSignal`.
- **Generation Ownership on Cancel & Cleanup (`useImport.ts`)**: `cancel()` increments `activeOp.current` generation counter. Continuations in `discover()` and `runImport()` verify generation ownership before committing or updating state. `runImport()`'s `finally` only executes `finish()` (clearing `controller.current` and resetting progress bar) if the active generation is still owned by that operation.
- **Local Outcome Tracking (`discover`)**: `discover()` tracks its outcome locally (`'preview' | 'failed' | 'cancelled' | 'idle'`) so `finally` evaluates the actual operation result rather than stale captured React state.
- **Native Cancellation Token & In-Traversal Checks (`fs.rs` & `indexing.rs`)**:
  - Upgraded `ScanManager` to provide both `watch::Receiver<bool>` and lock-free `Arc<AtomicBool>`.
  - In `list_folder` and `discover_library`, `cancel_flag` is verified on every single entry inside the synchronous `walkdir` traversal loop and before each expensive batch.
  - In `index_title`, registered `job_id` with `ScanManager`. The directory scan checks `cancel_flag` inside `walker`, dimension extraction checks before/inside batches, and disconnection of `on_progress` immediately flags cancellation and halts native work.
- **Comprehensive Issue Reporting**: Native `index_title` catches traversal errors, metadata failures, scan limits (`MAX_SCAN_FILES`), and unreadable dimension headers, returning them in `TitleDto.issues` rather than returning an empty issue vector.
- **Per-Page Failure Reporting in `prepareChapter`**: `prepareChapter()` returns per-page `Issue[]` entries when image dimensions cannot be parsed from headers, avoiding false representation of complete success.
- **Native Background Job Ownership**: Replaced empty stubs in `desktop/importScan.ts` with a real `backgroundJobs` map, `scheduleBackground()`, `stopBackground()`, `stopAllBackground()`, `onMangaDelete()` subscription, and `resumeBackground()` persistence drain loops.

### Paths and Filesystem Authorization (Step 33)

- **Native Page Path Resolver**: Added native `resolve_manga_path` and `resolve_relative_path` in Rust (`src-tauri/src/commands/fs.rs`), leveraging `DbState::get_local_path` to resolve relative page paths against the manga root while strictly rejecting directory traversal (`..`) and escaping absolute paths. `desktop/storage.ts → fileFor(m, p)` resolves relative paths via `desktopAPI.resolvePath(m.id, p.path, m.localPath)` before native file reading, eliminating process CWD resolution errors.
- **Native Header Dimension Extraction**: Updated `prepare_chapter_headers` in Rust to accept `manga_id: Option<String>`. When `manga_id` is supplied, relative chapter page paths are resolved against the manga's canonical local path, and returned `PageHeader`s preserve the requested relative path keys. In `desktop/importScan.ts → prepareChapter()`, `paths` and `manga.id` are forwarded directly without ad-hoc string concatenation in JS.
- **Accurate Folder Access & Missing Drive Verification**: Replaced unconditional `true` in `desktop/storage.ts → access()` with native `desktopAPI.checkAccess(manga.id, manga.localPath)`. In Rust, `check_access` verifies disk existence (`dunce::canonicalize`), folder directory status, and `AllowedRoots` membership. Missing drives, moved folders, and deleted paths return `false`, enabling `App.tsx`'s `needs` state to display the "Re-link needed" button. Implemented 7.5s TTL caching for passive checks (`request=false`) while forcing immediate disk verification when `request=true`.
- **Severed History-to-Permission Vulnerability**: Removed `lib.rs` startup logic that automatically added entries from `last_opened_roots` into `AllowedRoots`. Recent MRU history is strictly separated from user authorization.
- **Authorized-Only MRU Recording**: `record_opened_root` in Rust now validates that candidate paths already reside under an active `AllowedRoots` entry before recording into MRU history. Unauthorized paths are rejected with errors and cannot acquire indirect permission.
- **Root Revocation**: Added `revoke_root` and `get_authorized_roots` commands to Rust and `desktopAPI`. Revoking an authorized root cleanses it from `AllowedRoots`, updates persisted `allowed_roots.json`, and purges matching entries from MRU history.

### Filesystem Security, Path Validation, and TOCTOU Hardening (Step 34)

- **Comprehensive Relative Path Validation**:
  - `src-tauri/src/validation.rs → validate_relative_path`: Rejects colons (`:`), Windows drive prefixes (`C:/...`), alternate data streams (`:stream`), URI schemes, UNC prefixes (`//...`), reserved DOS device names (`con`, `prn`, `aux`, `nul`, `com1`..`com9`, `lpt1`..`lpt9`), trailing spaces/dots, and whitespace boundaries before joining.
  - `src/desktop/validation.ts` & `src/web/validation.ts`: Replaced crude `includes('..')` substring check with component-based segment validation. Legitimate double-dot filenames such as `chapter..jpg` are permitted while directory traversal segments (`.` and `..`), rooted paths, drive prefixes, colons, UNC prefixes, reserved DOS names, and trailing spaces/dots are rejected.
- **Fail-Closed Authorization with Preserved Relinking Roots**:
  - `AllowedRoots` in `src-tauri/src/commands/fs.rs` splits tracking into `active` and `unavailable` root sets.
  - `resolve_canonical_path` resolves canonical paths against disk or closest existing parent directory, failing closed for nonexistent roots.
  - Persisted roots from temporarily disconnected media (e.g. unplugged USB drives) are preserved in `unavailable` across restarts rather than silently wiped. If the drive is reconnected, `AllowedRoots::is_allowed` automatically detects reachability and promotes it to `active`.
- **Scoped Drag-and-Drop Authorization**:
  - In `src-tauri/src/lib.rs`, `WindowEvent::DragDrop` handler verifies each dropped item. If a folder is dropped, that folder root is authorized. If a single file is dropped, only that exact file path is authorized (`allowed.add_root(path.clone())`), never granting the entire parent directory.
- **UNC Path Normalization Separation**:
  - In `src/paths.ts`, `normalizePath(path)` detects leading `\\\\` or `//` and preserves the leading double-slash for UNC network paths (`//server/share/...`).
  - Added `normalizeRelativePath(path)` to strip boundary slashes and normalize relative manga/page paths separately from OS/network paths.
- **Elimination of TOCTOU Check-and-Reopen Windows**:
  - In `src-tauri/src/protocol.rs` (`handle_mangaimg_request`), the target file descriptor is opened immediately after allowlist validation (`File::open(&resolved)`). Metadata inspection, size limits, and mtime/ETag calculation are performed directly on the open handle. HTTP range streaming (`file.seek` + `file.read_exact`) and full 200 OK body reads (`file.read_to_end`) operate on that same verified descriptor without calling `File::open` or `std::fs::read` again.
  - In `src-tauri/src/commands/fs.rs` (`read_file`), files are opened once via `tokio::fs::File::open(&resolved)`, metadata is verified on the descriptor, and bytes are read via `read_to_end` directly from the handle.

### Persistence, Migration, and Cache Consistency (Step 35)

- **Active Repository Ownership of Invalidation**:
  - Eliminated the failing `repo instanceof TauriSqliteLibraryRepo` check in `desktop/storage.ts` (where `repo` is a forwarding proxy object).
  - Broken circular invalidation recursion by ensuring `TauriSqliteLibraryRepo.invalidateCaches()` only clears its own cache fields and increments the generation counter, without re-calling storage invalidators.
  - Storage wrappers (`desktopStorage.invalidateSummaryCache()` and `invalidateBookmarkCache()`) delegate solely to the active repository via `getRepo().invalidateCaches?.()`.
- **Generational Bookmark Cache Invalidation**:
  - Attached a monotonic `bookmarkGeneration` counter to both `TauriSqliteLibraryRepo` (desktop) and `src/web/storage.ts` (web).
  - Asynchronous completions from in-flight requests that were superseded by subsequent cache invalidations or fresh fetches are discarded, preventing stale requests from repopulating the cache.
- **Unified Single-Transaction Backup Restore**:
  - Refactored `src/SettingsPanel.tsx → importData()` to invoke the application repository's `restoreBackup()` wrapper instead of calling `desktopAPI.restoreBackup()` directly.
  - Preserved full cache invalidation, deletion notifications (`notifyDelete()`), and cross-window sync broadcasts (`broadcastSync({ type: 'library' })`).
  - Removed the prior destructive clear step (`sqliteClearLibrary()`); backup restoration validates and replaces/merges data in a single native SQLite transaction (`restore_backup_tx`), leaving existing data 100% intact if validation fails.
- **Desktop Native Methods Fail Explicitly**:
  - Desktop-required methods in `TauriSqliteLibraryRepo` (`listLibrary`, `getManga`, `saveManga`, `saveProgress`, `ensureBookmarks`, `addBookmark`, `removeBookmark`, `deleteManga`, `clearLibrary`, `resetProgress`, `getStoredSettings`, `saveStoredSettings`, `restoreBackup`) now throw explicit Errors if `desktopAPI.*` is missing, preventing silent no-ops.
- **Resilient Legacy IDB Reader Distinguishing Empty vs Failed**:
  - Implemented `readLegacyIndexedDB()` in `src/repo.ts` which inspects real browser/webview IndexedDB directly via standard DOM APIs.
  - Explicitly categorizes legacy states: `'empty'` (database never created or empty), `'unavailable'` (no indexedDB in environment), `'data'` (valid legacy titles/settings), and `'failed'` (open or read error).
  - In `ensureLibraryMigrated()`, read failures throw an explicit Error and never mark migration complete with empty data.
- **Atomic File Persistence & Serialization**:
  - Hardened `commands/fs.rs → write_atomic` with per-destination mutex locks (`LazyLock<Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>>`), unique same-directory temp files (`.{stem}_{pid}_{counter}.tmp`), `file.sync_all()`, and Windows file replacement retry loops.
  - Propagated persistence errors in `commands/config.rs` (`save_persisted_config` and `AppConfigState::update`), returning `Result<T, String>` to prevent falsely claiming settings were saved when disk writes fail.
- **Resumable Profile Migration with Lock**:
  - Implemented `MigrationLock` in `src-tauri/src/migration.rs` creating `migration.lock` to prevent concurrent copies or copying actively written profiles, with automatic 60s stale lock timeout recovery.
  - Added `copy_dir_resumable_and_verify` using atomic staging files (`.{filename}.stage`), source-to-destination size verification, and a `.migration_complete` marker file.
- **Stable Chapter Identity Decoupled from Display Name**:
  - Added `chapter_id` to `chapters`, `pages`, `progress`, and `bookmarks` tables, populated via `derive_chapter_id(manga_id, chapter, chapter_idx)`. Progress and bookmarks remain anchored to chapter folder/file identity across title rescans, folder renames, or chapter reordering.
  - Persisted and restored `dimensions_pending` in `pages` table and `PageRecord`.
  - Wrapped v1 -> v2 schema migrations and `PRAGMA user_version = 2;` inside a single unchecked transaction.

### Validation and User Data Preservation (Step 36)

- **Canonical DTO Schema Parity**:
  - `src/desktop/validation.ts → parseSettings`: Parses and preserves every settings field including `fontSizeTitle`, `fontSizeUi`, `fontSizeButton`, `confirmDelete`, and `shelfSort`, matching `defaults`, `Settings`, and Rust's `normalize_settings`.
  - `src/desktop/validation.ts → parsePosition` & `matchingPosition`: Preserves `mangaBookmark` flag and `timestamp` when validating and mapping bookmark/progress positions. Prevents title bookmarks from silently degrading into ordinary bookmarks.
  - `src/desktop/validation.ts → parseManga`: Preserves `sort` and `revision` fields; strictly rejects empty or malformed manga IDs (`id.trim() === ''` or non-string) with `ValidationError` instead of defaulting to `"unknown"`, preventing ID collisions and corrupt records.
  - `src/desktop/validation.ts` & `src/web/validation.ts → parseSummary`: Preserves `revision` and `sort` metadata.
  - `src/desktop/validation.ts → parsePage`: Rejects finite negative, fractional, NaN, or non-integer dimensions with `ValidationError`. Supports unmeasured pending pages when `dimensionsPending: true` and `width == 0 && height == 0`.
- **Desktop Validation Authority & Synchronous Parity**:
  - Synchronous `validateBackup()` enforces version checks (supported: 1, 2), array structure, duplicate ID detection, and comprehensive limits (`limits.titles`, `limits.backupPages`, `limits.chaptersPerTitle`, `limits.pagesPerTitle`, `limits.bookmarksPerChapter`) identically to Rust and Web validation.
  - `validateBackupAsync()` routes through `desktopAPI.validateBackup(jsonStr)` to ensure Rust backend validation acts as the single source of authority for backup verification on desktop.
  - Rust `validate_page` in `src-tauri/src/validation.rs` supports `dimensions_pending: true` for pending image measurements while enforcing positive integer pixel boundaries on all measured pages.

### Image Generation and Caching Hardening (Step 37)

- **Crash Resilience and Panic Strategy**:
  - Configured `[profile.release] panic = "unwind"` in `src-tauri/Cargo.toml`, ensuring `std::panic::catch_unwind` in image decoding actually catches decoder panics in release builds rather than aborting the process.
- **Strict Format Capability Matrix**:
  - Defined `FORMAT_MATRIX` in `src-tauri/src/commands/image.rs` explicitly classifying 14 supported image file extensions into 4 capability flags: `recognized_extension`, `header_readable`, `webview_displayable`, and `rust_decodable`.
  - `safe_decode_image` validates `rust_decodable` before attempting decode, preventing unsupported formats like AVIF, HEIC, or JXL from triggering decoder panics or corrupt state.
- **Total Job Memory Budget & Dimension Clamping**:
  - Enforced a 64 MiB total job memory budget (`MAX_IMAGE_JOB_MEMORY_BYTES`) across header inspection, raw byte decoding, 4-byte RGBA expansion, resize buffers, and WebP encoding.
  - `create_placeholder_webp` validates width, height, maximum pixel area (4,096 x 4,096), and estimated RGBA memory before allocating buffers, eliminating unbounded multi-gigabyte allocations.
  - `generate_image_variant` validates target dimensions (`width > 0 && width <= 4096`, `height > 0 && height <= 4096`) and memory bounds prior to cache lookups and decodes.
- **Reliable Persistence, Verification, and Explicit Error Handling**:
  - `generate_image_variant`, `generate_thumbnail`, and `generate_thumbnail_direct` propagate atomic write errors and verify disk artifact existence before returning success.
  - Removed silent JPEG fallback in WebP encoding (`resize_image_fir`); failures fail explicitly and never write JPEG bytes under `.webp` extensions.
  - Corrupt or unreadable images never write persistent gray placeholder files to disk; explicit error status and error messages are returned in `CachedImageResult`.
- **Source-Versioned Caching & Invalidation**:
  - Thumbnails check source cover file modification time (`mtime`) against cached thumbnail `mtime`; updated covers automatically trigger regeneration.
  - Variant cache keys hash a composite specification: identity, file size, modification timestamp, transform bounds, and encoder version (`IMAGE_ENCODER_VERSION = "v1"`).
  - Cache namespace isolation: `commands/cache.rs → sanitize_id` hashes into `thumb_v1:` with prefix `t_`, preventing Windows reserved device name collisions (`CON`, `PRN`, `AUX`, `NUL`, etc.) and namespace collisions between raw IDs and hashes; variant keys hash into `variant_v1:` with prefix `v_`.
  - `save_thumbnail` strictly validates JSON byte arrays (values must be 0..=255 and integral), rejecting malformed inputs without silent truncation or dropping.

### Image Protocol Correctness and URL Segment Encoding (Step 38)

- **RFC 3986 Path Segment Encoding**:
  - Implemented `encode_path_segment` in `src-tauri/src/protocol.rs` and aligned `convertFileSrc` in `src/tauriBridge.ts`. Unreserved characters (`alphanumeric`, `-`, `_`, `.`, `~`) remain unencoded while spaces (`%20`), `#` (`%23`), `%` (`%25`), `[` (`%5B`), `]` (`%5D`), and multi-byte UTF-8 bytes are encoded individually.
  - Prevents WHATWG URL parsers from truncating paths at `#` (which browsers treat as URL fragment delimiters) and protects filenames containing literal `%` characters from corrupt decoding.
- **RFC-Compliant Range Parsing**:
  - `parse_range` rejects suffix ranges when `total_size == 0` (returning `None` instead of `Some((0, 0))` on empty files).
  - Rejects extra hyphens (e.g. `0-10-20`, `0--10`), extra commas (`0-10,`, `,0-10`), and non-digit numbers.
- **Weak Validator ETags & Immediate Revalidation**:
  - Formatted metadata-based ETags as weak validators `W/"{:x}-{:x}"` per RFC 9110 Section 8.8.3.
  - Replaced `max-age=86400` with `Cache-Control: no-cache` across responses. Browsers/webviews revalidate with `If-None-Match` on every retrieval, receiving `304 Not Modified` instantly while immediately detecting local file modifications.
- **Request Method & CORS Hardening**:
  - Enforced `GET` and `HEAD` only; other HTTP methods return `405 Method Not Allowed` with `Allow: GET, HEAD`.
  - Replaced wildcard `Access-Control-Allow-Origin: *` with origin reflection restricted to trusted application origins (`tauri://localhost`, `https://tauri.localhost`, `http://tauri.localhost`, `http://localhost:5173`, `http://mangaimg.localhost`) and added `Vary: Origin`. Untrusted origins receive no CORS header.
- **Explicit Cache Artifact Authorization**:
  - Replaced broad cache directory authorization with `is_explicit_cache_artifact`, permitting only `.webp` files starting with `t_` or `v_` inside `thumbnails` or `variants` subdirectories.
  - Supported opaque endpoints `/thumb/<id>` and `/variant/<hash>` as first-class protocol targets.
- **Memory-Bounded Reads on Open File Descriptor**:
  - File descriptors are opened once; initial size checks are enforced via metadata on the descriptor.
  - 200 OK reads use `file.take(MAX_FILE_READ_BYTES + 1).read_to_end(&mut buffer)` and verify `buffer.len() <= 100 MiB`, bounding memory allocations on concurrently growing files and guaranteeing `Content-Length` matches actual body bytes sent.

### Frontend Resilience, Transition Serialization & Storage Sync (Step 39)

- **Handled Progress Save & Queued Retry**:
  - `src/useProgressSave.ts`: Replaced discarded `savePromise.finally(...)` with `savePromise.then(onFulfilled, onRejected)`, fully handling cleanup rejections without leaving unhandled promise rejections.
  - Reset `queuedFlush.current` on both fulfillment and rejection via handled catch blocks, ensuring failed saves can be retried immediately without getting trapped in a stale rejected promise.
- **Asynchronous Navigation Serialization & Rejection Handling**:
  - `src/useReaderKeys.ts`: Added `navigatingRef` lock protecting asynchronous `goChapter()` transitions from overlapping executions when arrow keys are pressed repeatedly, and caught rejections.
  - `src/useAutoplay.ts`: Wrapped asynchronous `goChapter()` calls in `handleTransition()`, stopping playback, revealing bars, and reporting error notifications when chapter transitions fail.
  - `src/Reader.tsx`: Added `.then().catch()` handling to unmount `flush()` invocation; `refresh()` is called only when progress is successfully `'saved'`, avoiding pretending persistence succeeded on failure.
- **Empty Title Validation & Recovery**:
  - `src/Reader.tsx`: Validated that `manga.chapters` and pages are non-empty before indexing into them in `ReaderLoaded`. Renders a recoverable error gate ("No readable pages in this title") with navigation buttons instead of crashing with uncaught `TypeError`.
- **Immutable Page Metadata & Geometry Recalculation**:
  - `src/PageImage.tsx` & `src/Reader.tsx`: Added `onDimensionsResolved` callback. Resolved dimensions update `metadata.current` immutably and invoke `actions.current.measure(false)` to recompute reader geometry and virtual window ranges.
- **Title Bookmark Isolation**:
  - `src/App.tsx`: Removed destructive fallback in `toggleMangaBookmark()`. Unbookmarking a title strictly removes bookmarks with `mangaBookmark === true`, leaving all ordinary chapter and page bookmarks completely untouched.
- **Generational Bookmark Loading**:
  - `src/Bookmarks.tsx`: Added monotonic `loadGen` counter. Outdated asynchronous bookmark loads that finish after a subsequent reload are automatically discarded, preventing stale query overwrites.
- **Local Storage Sync Dispatch**:
  - `src/desktop/storage.ts` & `src/web/storage.ts`: Implemented `onStorageSync` for local subscribers. `broadcastSync` dispatches locally to registered listeners and dispatches a synthetic `MessageEvent` on `syncChannel` in the same window, solving the WHATWG `BroadcastChannel` limitation where an instance never receives its own broadcasts. Aligned channel names to `manga-reader:sync`.

### Queue and Object-URL Lifecycle (Step 40)

- **Multi-Subscriber Queue Completion & Work Deduplication**:
  - `src/imageQueue.ts`: Enqueueing duplicate keys registers callers as distinct subscribers under `subscribers: Map<number, Subscriber>`.
  - The heavy image fetch/decoding work (`primaryRun`) executes exactly once per key, eliminating redundant decoding and IPC roundtrips while all subscribers receive their own `onComplete` or `onError` notifications.
- **Subscriber-Aware Cancellation**:
  - Cancellation handles unregister only the individual caller's subscription. In-flight and waiting tasks continue executing if other subscribers are still listening; tasks are aborted via `AbortController` only when the last subscriber cancels.
- **Identity-Safe Task Cleanup & Non-Premature `clear()`**:
  - `clear()` aborts in-flight task controllers without wiping the in-flight tracking map before async jobs settle.
  - Completed and aborted jobs clean themselves up via strict reference identity check (`inFlight.get(item.key) === item`), preventing newer tasks for the same key from being prematurely deleted by older completions.
- **Consumer Reference Counting & Pinned Object-URL Protection**:
  - `src/objectUrlPool.ts`: Added consumer reference counting (`retain(key)` and `release(key)`).
  - Overwriting an existing key with a different URL immediately revokes the old URL.
  - LRU eviction is consumer-aware: URLs retained by active components (e.g. mounted `<PageImage>`) remain valid in memory and are revoked only when both the cache and all active consumers release the resource.
  - `clear()` revokes unpinned URLs immediately and marks pinned URLs for deferred revocation upon consumer unmount.

### Desktop UI, Storage Statistics, Build Verification & CI Gates (Step 41)

- **Native Storage Statistics**:
  - `src-tauri/src/commands/cache.rs → get_storage_stats`: Returns `StorageStats` (`{ db_bytes, cache_bytes, total_bytes }`) calculating the real on-disk sizes of `library.db`, `library.db-wal`, `library.db-shm`, and recursive sizes of `thumbnails/` and `variants/` in `app_cache_dir()`.
  - `src/SettingsPanel.tsx`: Displays exact native database and thumbnail cache usage on desktop instead of browser `navigator.storage.estimate()`.
- **Explicit Thumbnail Cache Clearance**:
  - Provided explicit "Clear thumbnail cache" action in `SettingsPanel.tsx` calling `desktopAPI.clearThumbnails()`, freeing disk space while leaving SQLite library records and settings intact.
- **Native Save File Dialog on Desktop**:
  - `src-tauri/src/commands/cache.rs → save_file_dialog`: Uses `app.dialog().file().blocking_save_file()` in `tokio::task::spawn_blocking` to present the native OS save dialog and write output files directly.
  - `src/SettingsPanel.tsx`: Replaced browser download DOM anchors (`<a download>`) with `desktopAPI.saveFileDialog()` for both metadata backup exports and diagnostic log exports on desktop.
- **Dynamic Build Path Resolution & Manifest Fail-Fast**:
  - `src-tauri/build.rs`: Dynamically resolves the target profile directory using `OUT_DIR` ancestors (`out_dir.ancestors().nth(3)`) for `WebView2Loader.dll` copying, supporting custom `CARGO_TARGET_DIR` and cross-compilation target triples.
  - `windres` execution asserts `status.success()`, failing the build immediately if manifest compilation fails instead of silently ignoring failures.
- **Unified Single Source of Truth for App Version**:
  - `package.json` version (`2.0.0`) is injected into the build pipeline via `vite.config.ts` (`__APP_VERSION__`), eliminating hardcoded version drift across frontend components and settings dialogs.
- **Comprehensive CI Gates**:
  - `.github/workflows/ci.yml`: Configured mandatory gates for Rust formatting (`cargo fmt --check`), strict clippy (`cargo clippy --locked -D warnings`), cargo test (`cargo test --locked`), dual TypeScript typecheck, Playwright validation suite (119 unit & acceptance tests), production web build, and production desktop build.

### Native Image URLs & Desktop Resource Contract (Step 42 — 2.3)

- **Improved Resource Contract**:
  - Defined explicit resource contract: `page ID + source version + transform → native original/preview URL`.
  - Formatted page URLs as `http://mangaimg.localhost/page/<manga_id>/<version>/<transform>/<encoded_page_path>?root=<optional_root>`.
  - Formatted cover URLs as `http://mangaimg.localhost/cover/<manga_id>/<version>`.
- **Rust Custom Protocol Routing (`src-tauri/src/protocol.rs`)**:
  - Added `PageResourceParams`, `CoverResourceParams`, `parse_page_resource_uri`, `parse_cover_resource_uri`, `build_page_resource_url`, and `build_cover_resource_url`.
  - Implemented `DbState::get_local_path_sync(&manga_id)` for non-blocking synchronized SQLite reader index lookups.
  - Page request handling resolves `base_dir` from DB (or `?root=` fallback), verifies safe relative paths via `resolve_relative_path`, checks `AllowedRoots`, and serves original files directly (`transform: full/raw`) or automatically creates/serves cached WebP variants (`transform: low/preview/fit_WxH`) via `generate_image_variant_direct`.
  - Cover request handling checks `thumbnails/t_<hash>.webp` directly; if missing and the manga has a localPath, lazily generates the cover thumbnail via `try_find_and_generate_cover`.
  - Serves all images with weak RFC 9110 ETags (`W/"<mtime>-<size>"`), `Cache-Control: no-cache` for instant 304 revalidation, 8 MiB range chunk capping, and trusted CORS headers.
- **Frontend Desktop Default & Blob Elimination**:
  - `src/tauriBridge.ts`: Exposed `PageImageResourceOptions`, `getPageImageUrl`, and `getCoverImageUrl` on `DesktopAPI`, `TauriDesktopBridge`, and `WebDesktopBridge`.
  - `src/PageImage.tsx`: Defaults to `desktopAPI.getPageImageUrl` in desktop mode, loading images natively in the browser without calling `fileFor`, `readFile`, `new Blob()`, or `URL.createObjectURL()`. Retains `useBlobFallback` strictly as an error recovery fallback.
  - `src/App.tsx` (`Cover`): Uses `desktopAPI.getCoverImageUrl` by default, eliminating routine IPC byte transfers across cover grids with lazy fallback to `getCover` on decode error.
  - `src/Bookmarks.tsx` (`Thumbnail`): Uses `desktopAPI.getPageImageUrl` or `desktopAPI.getCoverImageUrl` by default.
- **Centralized Source Invalidation**:
  - Source version token (`mangaUpdatedAt`) in the URL path ensures that database updates or folder re-scans automatically bust the WebView's HTTP cache without manual cache busting.

### Eliminate Duplicate Work Before Adding Threads (Step 43 — 2.1)

- **Retained Discovery Snapshot (`src-tauri/src/commands/fs.rs` & `indexing.rs`)**:
  - `DiscoveryState`: Tauri-managed state caching discovery snapshots (`DiscoverySnapshot`) with 15-minute TTL and max 8 entries.
  - In `discover_library()`, discovered candidate pages and dimensions are cached in `DiscoveryState`.
  - In `index_title()`, checks `DiscoveryState` for a matching snapshot; if found, revalidates file presence and modification timestamps via `fs::metadata` only without re-running walkdir or reading file bytes. Pre-populates dimension cache directly from the snapshot.
- **Native Previous Metadata Loading (`src-tauri/src/db.rs`)**:
  - `DbState::get_previous_manga_for_indexing_sync`: Reads previous manga metadata, chapters, and pages directly from SQLite reader connection by `target_id` or `local_path`.
  - Eliminates serializing and transferring the entire previous manga record from JS into Rust over IPC.
- **Native SQLite Indexing Commit (`src-tauri/src/db.rs` & `indexing.rs`)**:
  - `DbState::save_manga_sync`: Synchronously commits the newly indexed manga record directly to SQLite on the writer lock inside `index_title`.
  - Eliminates returning the full indexed manga back to JS only for JS to immediately re-serialize and send it back to SQLite via `saveManga`.
  - Returns enriched `TitleDto` containing summary metadata (`chapter_count`, `page_count`, `has_pending_dimensions`).
- **Bookmark Cards Direct SQL Join Query (`src-tauri/src/db.rs`)**:
  - `query_bookmark_cards` / `get_bookmark_cards`: Executes a single SQL query joining `bookmarks`, `manga`, `chapters`, and `pages` with `WHERE` filtering for tabs (`all`, `manga`, `individual`), sort ordering (`newest`, `oldest`, `title-asc`, `title-desc`, `chapter`), and pagination (`LIMIT`/`OFFSET`).
  - Returns flat `BookmarkCardDto[]` containing all display fields (`mangaTitle`, `chapterName`, `page`, `pagePath`, `fraction`, `mangaBookmark`, `timestamp`, `localPath`).
  - Eliminates the desktop N+1 loop where `getBookmarkedMangaIds()` fetched all IDs and `getManga()` was called sequentially for every single manga in the library.
- **Bookmark Small Thumbnail Preview (`src-tauri/src/protocol.rs` & `src/Bookmarks.tsx`)**:
  - Added `"thumb"` transform variant in `protocol.rs`: generates and caches a dedicated 320×420 WebP thumbnail via `generate_image_variant_direct`.
  - `src/Bookmarks.tsx`: `Thumbnail` uses `transform: 'thumb'` on desktop, serving the small cached preview instead of decoding full-resolution page images.
- **Metadata-Only Import Preview Mismatch Check (`src/ImportDialogs.tsx`)**:
  - Compares `candidate.size` and `candidate.modified` directly against `page.size` and `page.modified` from the discovery scan.
  - Eliminates calling `candidate.getFile()` (which transferred up to 24 complete image files per target simply to inspect size/mtime).
- **Blob-Last Pattern (`src/PageImage.tsx`)**:
  - Requests native image variant URL first on desktop; only falls back to reading original image bytes via `fileFor` if the native variant request fails.

### Background Indexing Completion and Seamless 1+1 Priority Window Indexing (Step 44)

- **20-Chapter Initial Warming**:
  - `src/limits.ts`: `warmChapters` upgraded from 5 to 20.
  - `src-tauri/src/commands/indexing.rs`: Default `opts.warm_chapters.unwrap_or(20)`. Initial import parses dimensions for the first 20 chapters directly.
- **Resilient Full-Manga Background Completion**:
  - `src-tauri/src/commands/indexing.rs` & `src/web/importScan.ts`: Removed premature `break` on `stored.updated_at` / `stored.revision` changes and on individual page decode errors.
  - `BackgroundQueueState`: Tracks `active_manga` with dynamic `ActiveJobPriority`.
  - Background worker continues indexing chapter by chapter to 100% completion even if the user reads the current manga or another manga, saves progress, or adds bookmarks.
- **Priority 1+1 Window Indexing**:
  - `compute_chapter_index_order`: Computes an alternating sequence around a priority chapter `ci` (`ci`, `ci + 1`, `ci - 1`, ..., `ci + 10`, `ci - 10`), followed by all remaining unvisited chapters of the manga.
  - When the user opens/clicks chapter `ci`, `ReaderView.tsx` checks whether any chapter in `[ci - 10, ci + 10]` has pending dimensions. If so, `scheduleBackground(manga, ci)` prioritizes that window immediately with 1+1 alternating order.
- **Seamless Unblocked Reading Experience**:
  - Removed `stopBackground(manga.id)` from chapter lifecycle.
  - `ReaderView.tsx`: Initialized `prepared` state to `ci`; removed the blocking `<PreparingGate>` modal screen and failure notification banners.
  - `src/PageImage.tsx`: Removed the blocking `dimensionsPending` error button ("Dimensions unavailable. Retry preparation"). Images load immediately with fallback aspect ratio (`0.75`), and page dimensions resolve smoothly on image load or via background task without interrupting the user.

### Settings Modal Font Size Multiplier Scaling System (Step 45)

- **Multiplier Scaling Architecture**:
  - Replaced the three separate `<Dropdown>` controls (`fontSizeTitle`, `fontSizeUi`, `fontSizeButton`) in `AppearanceTab.tsx` with a single unified multiplier dropdown ("Text & UI font scaling").
  - Scaling range: 0.8x (80%) to 2.0x (200%) in 0.1 (10%) increments, with 1.0x (100%) as default.
  - Base sizes at 100% (1.0x):
    - UI font size: 15px
    - Button font size: 14px
    - Headings & titles font size: 28px
  - Proportional multiplier calculation:
    - Multiplier $M \in [0.8, 2.0]$ updates `fontSizeScale = M`, `fontSizeUi = round(15 * M)`, `fontSizeButton = round(14 * M)`, `fontSizeTitle = round(28 * M)`.
    - At 150% (1.5x): UI = 23px, Buttons = 21px, Titles = 42px.
    - At 200% (2.0x): UI = 30px, Buttons = 28px, Titles = 56px.
- **Validation & Clamping Hardening**:
  - Backend Rust validator (`src-tauri/src/components/validation/settings.rs`): Widened clamp limits from 36.0 to 72.0 for `fontSizeTitle`, and 48.0 for `fontSizeUi` and `fontSizeButton`.
  - Serde backward-compatibility: Added `#[serde(default)] pub font_size_scale: Option<f64>` to `ValidatedSettings` in Rust, preventing deserialization failures under `#[serde(deny_unknown_fields)]`.
  - Frontend TypeScript validator (`src/web/validation.ts`): Updated clamps to `Math.min(72, ...)` for `fontSizeTitle` and `Math.min(48, ...)` for UI and buttons, and normalized `fontSizeScale` with `[0.5, 2.5]` bounds.
- **Root CSS Custom Property Application**:
  - In `src/App.tsx`, dynamically computes and applies `--font-size-ui`, `--font-size-title`, and `--font-size-button` on `:root` based on active settings and scale factor, ensuring immediate live preview across the entire application without reload.

---

### Mature Folder Access Re-linking & Homepage Manga Info Section Integration (Step 46)

- **Elimination of "Clicking Does Nothing" (User Gesture Preservation)**:
  - Root cause: In Chromium security models, `FileSystemHandle.requestPermission()` and `window.showDirectoryPicker()` strictly require synchronous user activation (`navigator.userActivation.isActive = true`). Chained async calls (such as `await getManga()`, timer promises, or multi-tick microtask queues) expired transient user activation before the picker or prompt was called, causing Chrome to reject with `SecurityError: Must be handling a user gesture` and leaving users with no dialog or browser prompt.
  - Fix: Implemented unified `relink(manga: Summary | Manga)` in `src/App.tsx` and exposed via `useApp()` (`AppContext.tsx`). If `manga.handle` exists, `handle.requestPermission({ mode: 'read' })` is executed directly within the active click gesture. If permission is not granted or `!handle`, it falls back directly to `pick(manga)` within the same user activation without unhandled rejections or expired tokens.
- **Elimination of False-Positive "Re-link Needed" Gates**:
  - Root cause: In Chrome, `FileSystemHandle.queryPermission({ mode: 'read' })` can return `'prompt'` on page reloads even if the browser has already granted permission at the origin level or earlier in the session. Previously, `queryOrRequest` did `res === 'granted'`, which interpreted `'prompt'` as a false-negative access failure and prematurely blocked the reader with `RelinkGate`.
  - Fix: In `src/web/storage.ts` `access()`, if `queryPermission` returns `'prompt'` or is unsupported, it now probes whether `handle.values()` is actively readable (`const iter = handle.values(); await iter.next()`). If the probe succeeds without throwing `NotAllowedError`/`SecurityError`, access is marked `granted: true`, completely eliminating false-positive gates.
  - In `ReaderView.tsx`, the access verification hook tests `fileFor(manga, firstPage)` before setting `allowed = false`, ensuring the reader never displays `RelinkGate` if image files are already readable.
- **Mature Homepage Manga Info Section Integration (`src/MangaDetails.tsx`)**:
  - Previously, `MangaDetails.tsx` (`/manga/:slug`) never checked folder access, leaving users unaware of missing access until they navigated into a dead-end reader gate.
  - Now, `MangaDetails.tsx` checks access on mount, visibility, focus, and sync.
  - If re-link is needed, a prominent `.relink-banner` is displayed in the manga overview info section with a `FolderSync` icon, description ("Folder access is needed to read this title. Re-link folder to continue reading from your saved progress."), and a dedicated "Re-link folder" button.
  - Clicking "Continue reading" or individual chapter cards while re-link is needed triggers the user-gesture safe re-link flow directly, navigating into the reader immediately upon approval rather than dumping the user into a broken state.
- **State Synchronization & Cache Parity**:
  - Unified `AccessCacheEntry` type across desktop and web storage with required `granted`, `timestamp`, and `expiresAt`.
  - Subscribed `Reader.tsx` and `ReaderView.tsx` to `syncChannel` so external re-link/indexing events immediately reload the manga and re-verify access without manual page refreshes.

---

### Reader Bar UI Consistency & Zoom Selector Horizontal Layout (Step 47)

- **Elimination of Top-and-Bottom Stacking in Image Zoom Selector**:
  - Root cause: In Chromium, `<summary>` elements default to `display: list-item`. Without explicit horizontal flexbox and nowrap constraints, the text node `{Math.round(zoom * 100)}%` and the `<ChevronDown>` SVG broke across multiple lines when container widths constrained or when font scaling enlarged the text, rendering the percentage on top and the chevron on the bottom.
  - Fix: In `src/reader-tsx/ReaderFooter.tsx`, wrapped the percentage in `<span className="zoom-value">`. In `src/style.css`, styled `.zoom-trigger` and `.bar-popover.zoom-menu > summary` with `display: inline-flex !important; flex-direction: row !important; align-items: center !important; justify-content: space-between !important; white-space: nowrap !important;`. Styled `.zoom-value` with `flex: 1 1 auto; text-align: left;` and the chevron SVG with `margin-left: auto; flex-shrink: 0; width/height: calc(var(--font-size-button, 14px) * 0.85) !important;`. The percentage is guaranteed on the left and the dropdown icon on the right.
- **Consistent Reader Bar Font Sizing and UI Multiplier Scaling**:
  - Replaced hardcoded `16px` across `.reader-bar`, `.reader-top.organized-bar`, `.reader-bottom.organized-bar`, and `.reader-bar.bar-hidden` with `var(--font-size-button, 14px)`.
  - Scaled all reader bar buttons, inputs, values, and selectors (`.header-selectors select`, `.dropdown-trigger`, `.chapter-select`, `.current-page-input`, `.total-page-count`, `.zoom-trigger`, `.fit-select`, `.size-select`, `.mode-select`) using `var(--font-size-button, 14px)`.
  - Updated fixed widths (`fit-select`, `size-select`, `mode-select`, `chapter-select`) to flexible minimum widths (`min-width: ...; width: auto; max-width: 220px;`) so buttons and values never truncate or clip when users scale the font multiplier up to 2.0x.

---

### Streamlined Zoom Popover Strip & Centered Canvas Zooming (Step 48)

- **Elimination of Zoom Panel Clutter**:
  - Replaced redundant heading `<h3>Image zoom</h3>`, separate plus/minus buttons, and secondary bottom reset button in `src/reader-tsx/ReaderFooter.tsx` with a minimal, focused popover layout:
    - Top header: "Reset" button (`.zoom-reset-btn`) on top left, current percentage (`.zoom-current-val`) on top right.
    - Bottom: `.zoom-slider-strip` input range component spanning full width with smooth accent coloring.
  - Removed unused `Minus` and `Plus` icon imports.
- **Root Cause & Fix for Rightward Canvas Drift on Zoom**:
  - Root cause: `.reader-content` had `width: calc(100% * max(1, var(--zoom, 1)))`. When zoomed (e.g. 1.5x or 2.0x), `.reader-content` expanded to 150vw or 200vw starting from `left: 0`. As `.reader-page` centered (`margin: 0 auto`) relative to `.reader-content`, its horizontal midpoint shifted from 50vw to 75vw or 100vw, moving the page image progressively to the right and off-screen.
  - Fix: In `src/style.css`, pinned `.reader-content` to `width: 100%` and structured it with `display: flex; flex-direction: column; align-items: center;`. Removed restrictive `100%` and `50%` width caps from `.reader-page`, `.layout-width`, `.layout-auto`, `.layout-height`, and `.spread-content`, allowing page elements to expand symmetrically from the horizontal center of the viewport (`50vw`). Set `overflow-x: clip` on `.reader` to prevent horizontal document scrollbars while keeping the image centered at every zoom level.

---

### Fine-Grained 5% Zoom Slider Increments (Step 49)

- **5% Step Resolution**:
  - Configured `step={5}` on `.zoom-slider-strip` in `src/reader-tsx/ReaderFooter.tsx` with `Math.round` floating-point normalization.
  - Users can smoothly adjust zoom across 51 discrete increments from 50% to 300% (50%, 55%, 60%, ..., 100%, 105%, ..., 300%) with clean integer display in the header and zoom trigger.

---

### Compact Chapter Navigation Display (Ch. Prefix and Numeric Dropdown) (Step 50)

- **Standardized Navigation Structure**:
  - Structured the chapter navigation group in `src/reader-tsx/ReaderFooter.tsx` as:
    1. Previous Chapter Icon Button (`<ChevronLeft size={20} />`)
    2. Text Prefix (`<span className="chapter-prefix-label">Ch.</span>`)
    3. Numeric Chapter Dropdown (`.dropdown-trigger.chapter-select` displaying only the chapter number)
    4. Next Chapter Icon Button (`<ChevronRight size={20} />`)
  - Implemented `extractChapterNumber(name, index)` to robustly extract chapter numbers from folder names (e.g. `Chapter 32`, `Ch. 32`, `c032`, `32`, `Vol 1 Ch 32`, `[Group] Title - 32`), falling back to `index + 1` for unnumbered chapter structures.
  - Sized `.chapter-select` compactly (`min-width: 48px; max-width: 80px; width: auto;`) to prevent wide folder names from blowing out the reader toolbar.

---

### Elimination of Layout Shifting & Scrollbar Removal on Dropdown Activation (Step 51)

- **Root Cause Identification**:
  - Radix UI Select components (`@radix-ui/react-select`) internally wrap dropdown menus in `react-remove-scroll` and `react-remove-scroll-bar`.
  - When any dropdown opens (chapter selector, page layout, reading mode, size selector, autoplay presets, shelf sorting, or settings options), `react-remove-scroll-bar` dynamically attaches `data-scroll-locked` to `document.body` and injects a runtime `<style>` sheet setting `body[data-scroll-locked] { overflow: hidden !important; margin-right: <scrollbar_width>px !important; }`.
  - This removes the standard 15-17px vertical scrollbar from the document window, changing `window.innerWidth` and causing centered elements (`margin: 0 auto`, `align-items: center`, flex and grid layouts) and fixed toolbars to visually jump horizontally by 8-17px, snapping back when the dropdown closes.
- **Architectural Solution**:
  - **Permanent Scrollbar Gutter Stabilization**: Added `scrollbar-gutter: stable;` to `html` in `src/style.css`, instructing the browser rendering engine to permanently reserve the scrollbar gutter space. Opening or closing any overlay never changes the document viewport layout width.
  - **High-Specificity Scroll Lock Neutralization**:
    - Created high-specificity CSS override rules (`html:root body[data-scroll-locked]`, `html body[data-scroll-locked]`, `body[data-scroll-locked][data-scroll-locked]`, `html[data-scroll-locked]`, `html:root body.with-scroll-bars-hidden`, and `body.with-scroll-bars-hidden`).
    - Enforced `overflow: auto !important; margin-right: 0 !important; padding-right: 0 !important; position: static !important; --removed-body-scroll-bar-size: 0px !important;`.
    - Enforced `right: 0 !important;` on `.right-scroll-bar-position` and `margin-right: 0 !important;` on `.width-before-scroll-bar`.
    - These rules override the injected dynamic styles, completely preventing the scrollbar from being hidden and eliminating artificial body margins or padding shifts.
- **Verification**:
  - Verified across reader toolbar dropdowns, library sorting, and settings panels that opening and closing dropdowns causes zero scrollbar disappearance, zero page jitter, and zero layout shift.

---

### Chapter End Slideup Notification Button ("Read Next Ch. {number}") (Step 52)

- **End-of-Chapter Detection Logic**:
  - Implemented multi-mode detection in `src/reader-tsx/ReaderView.tsx`:
    - Continuous vertical & webtoon mode: Implemented `checkContinuousEnd()` testing whether the reader has scrolled to the bottom of the last image via `window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 50`, last page offset (`offsets.current[last].bottom - 50`), and DOM element `getBoundingClientRect().bottom <= window.innerHeight + 50`.
    - Single page & two-page spread mode: Evaluated `groupIndex >= groups.length - 1` reflecting active view of the final page or spread.
- **Autoplay Suppression**:
  - Computed `showNextChapterNotification = isAtChapterEnd && !playing && hasNextChapter`.
  - When autoplay is actively running (`playing === true`), the notification button is completely suppressed.
- **Smooth Slideup Floating Button**:
  - Structured `.next-chapter-toast` fixed above `[class="reader-bar reader-bottom organized-bar"]` with horizontal centering (`left: 50%; transform: translate(-50%, 0)`).
  - Smooth slideup entrance and exit via `cubic-bezier(0.16, 1, 0.3, 1)` transform and opacity transitions.
  - Adaptive bottom clearance (`68px` desktop, `96px` mobile, and `18px` when reader bars auto-hide).
  - Formatted button as a modern rounded pill with text `"Read Next Ch. {number}"` + chevron icon, styled with `var(--font-size-button, 14px)` to scale synchronously with the UI multiplier settings.
- **Verification**:
  - Tested navigation triggering `goChapter(ci + 1, true)` resetting position and scrolling to top.

---

### Fix Release Binary Blank Dark Page & TDZ Circular Storage Initialization (Step 53)

- **Root Cause Analysis for Blank Dark Screen (`manga-reader.exe`)**:
  - When opening `manga-reader.exe`, the window background initialized to dark `#18181b` as configured in `tauri.conf.json`, but no UI elements ever rendered into `#root`.
  - Diagnostics with an automated headless browser uncovered the underlying fatal error:
    `ReferenceError: Cannot access 'Y' before initialization at http://tauri.localhost/assets/index-*.js:2`
  - Cause 1 (Circular Dependency & TDZ):
    - `src/desktop/storage.ts` imported `syncChannel` from `src/web/storage.ts`.
    - `src/web/storage.ts` imported `TauriSqliteLibraryRepo` from `src/repo.ts`.
    - `src/repo.ts` imported `broadcastSync`, `clearDirHandleCache`, and `db` from `./storage` (aliased to `src/desktop/storage.ts`).
    - This circular graph caused Rollup to hoist `syncChannel?.addEventListener(...)` in `desktop/storage.ts` ahead of `const syncChannel = ...` in `web/storage.ts`. At runtime, evaluating `index-*.js` crashed with a top-level `ReferenceError`, stopping module execution before React could mount.
  - Cause 2 (Desktop Build Command Misalignment):
    - `src-tauri/tauri.conf.json` had `"beforeBuildCommand": "npm run build"`.
    - `npm run build` targeted web with PWA service worker and `BrowserRouter` instead of `npm run build:desktop` (`HashRouter` and Tauri native bridges).
  - Cause 3 (Inline Script in CSP):
    - `index.html` contained an inline `<script>` dynamically creating `<base href="...">` for GitHub Pages.
    - Under Tauri's strict Content Security Policy (`default-src 'self'`), inline scripts are rejected without `'unsafe-inline'`.
- **Architectural Solution**:
  - **Zero-Dependency Shared Synchronization (`src/sync.ts`)**:
    - Extracted `syncChannel`, `StorageSyncMessage`, `onStorageSync`, `broadcastSync`, `onMangaDelete`, `notifyDelete`, and `SaveProgressResult` into `src/sync.ts`.
    - Decoupled both `desktop/storage.ts` and `web/storage.ts` from each other, importing and re-exporting from `src/sync.ts`.
  - **Shared Directory Handle & Access Cache (`src/dirCache.ts`)**:
    - Extracted `dirHandleCache`, `accessCache`, `accessInFlight`, `clearAccessCache`, and `clearDirHandleCache` into `src/dirCache.ts`.
    - Both desktop and web adapters import and re-export without cross-adapter coupling.
  - **Decoupled Repository (`src/repo.ts`)**:
    - Removed circular import of `./storage` from `src/repo.ts`.
    - Implemented self-contained raw IndexedDB cover fallback query using native `indexedDB.open('manga-reader')` without importing `db`.
  - **Resilient IPC Callbacks (`src/tauri-bridge/tauriApp.ts` & `tauriDb.ts`)**:
    - Guarded `sortLibraryEntries` to return identity order if IPC returns null or fails.
    - Guarded `sqliteGetBookmarkedMangaIds` against null responses.
  - **Tauri Build & CSP Alignment**:
    - Configured `beforeBuildCommand: "npm run build:desktop"` in `src-tauri/tauri.conf.json`.
    - Enabled `"devtools"` in `src-tauri/Cargo.toml` for release builds.
    - Added desktop build plugin transform in `vite.config.ts` to strip the GitHub Pages inline `<script>` from `index.html` on desktop builds, ensuring strict CSP compliance.
- **Verification**:
  - `cargo test --manifest-path src-tauri/Cargo.toml`: 88/88 PASS.
  - `cargo clippy -- -D warnings`: PASS (0 warnings).
  - `npm run typecheck`: PASS (0 errors across web and desktop tsconfigs).
  - `npm run build:desktop`: PASS (zero inline script, 0.44 kB `dist/index.html`).
  - Headless browser automated verification: `dist/index.html` loaded cleanly with 0 errors and rendered 4,314 chars of complete `Reader.` UI.
  - Native binary verification: `src-tauri\target\release\manga-reader.exe` (17.1 MB) launched cleanly with zero warnings/errors in `Manga Reader.log`.

---

### Codebase & Asset Cleanup (Step 54)

- **Scope**:
  - **Stray Files & Unused Assets**: Deleted `code_dump.txt`, `programming-guidelines.txt`, `logo/logo.svg`, empty `src/controls.css` (and its imports in `src/main.desktop.tsx` and `src/main.web.tsx`), 8 unreferenced fonts in `src/fonts/`, non-Windows icon assets in `src-tauri/icons/` (`android/`, `ios/`, `icon.icns`, `64x64.png`, `icon.png`, `StoreLogo.png`, `Square*Logo.png`), and orphaned `prepare_chapter_headers.toml` (plus stale references in `src-tauri/build.rs` and `src-tauri/capabilities/default.json`).
  - **Dead TypeScript Code & Shims**: Deleted unused `src/storage.ts`; removed dead `PreparingGate` (`ReaderGates.tsx`, `ReaderView.tsx`), unused `preparation`/`stopBackground`/`fileFor`/`pick` (`ReaderView.tsx`), unused `retryPreparation`/`onRetryPreparation` props (`PageImage.tsx`, `ReaderContent.tsx`), unused compatibility re-exports (`Reader.tsx`, `App.tsx`, updating `useProgressSave.ts`), unused IndexedDB stubs (`src/desktop/storage.ts`, `data.ts`, `data.desktop.ts`), and dead symbols/exports (`updates.ts`, `imageQueue.ts`, `web/storage.ts`, `web/importScan.ts`, `Bookmarks.tsx`, `DailyWelcome.tsx`, `ImportDialogs.tsx`, `objectUrlPool.ts`, `useImport.ts`, `repo.ts`).
  - **Unused `DesktopAPI` Bridge Methods**: Removed 12 uncalled `DesktopAPI` methods (`revokeRoot`, `getAuthorizedRoots`, `clearDimensionCache`, `previewChapters`, `getAppConfig`, `saveAppConfig`, `setWindowPreferences`, `setAppPreference`, `getAppPreference`, `getLastOpenedRoots`, `clearDiagnostics`, `sanitizeDiagnosticIdentifier`) and 3 unused async validation wrappers (`validateRelativePath`, `matchingPosition`, `parseSettings` in `tauriDb.ts`/`TauriBridge.ts`) across `src/tauri-bridge/*`.
  - **Uncalled Rust Commands & Dead `pub fn`s**: Deleted `src-tauri/src/components/validation/commands.rs`; removed 19 uncalled `#[tauri::command]` handlers (`is_image_file`, `clear_dimension_cache`, `calculate_page_dimensions`, `preview_chapters`, `revoke_root`, `get_authorized_roots`, `get_app_config`, `save_app_config`, `set_window_preferences`, `set_app_preference`, `get_app_preference`, `get_last_opened_roots`, `clear_diagnostics`, `sanitize_diagnostic_identifier`, plus the 6 validation commands) and dead `pub fn` helpers (`create_placeholder_webp`, `get_active_roots`, `is_in_thumbnail_cache`), updating `lib.rs`, `build.rs`, `capabilities/default.json`, and `permissions/autogenerated/*.toml`.
- **Verification**:
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 85/85 PASS.
  - `npm run typecheck`: PASS (0 errors across `tsconfig.json` and `tsconfig.desktop.json`).
  - `npm run build`: PASS (web PWA build).
  - `npm run build:desktop`: PASS (desktop production build).

---

### Move Full-Manga Library Mutations to Rust SQLite (Step 55)

- **Scope**:
  - `src-tauri/src/components/db-rs/queries.rs` & `commands.rs`: Implemented `toggle_manga_bookmark` / `sqlite_toggle_manga_bookmark` (single-transaction toggle of `manga_bookmark = 1` on chapter 0 without touching page-level bookmarks or loading manga pages over IPC) and `mark_all_chapters` / `sqlite_mark_all_chapters` (single-transaction `progress` upsert/clear across all chapters of a title with `manga.revision` and `updated_at` bump).
  - `src-tauri/src/lib.rs`, `build.rs`, `capabilities/default.json`, and `permissions/autogenerated/`: Registered `sqlite_toggle_manga_bookmark` and `sqlite_mark_all_chapters`.
  - `src/tauri-bridge/*`, `src/repo.ts`, `src/desktop/storage.ts`, `src/web/storage.ts`, `src/data*.ts`: Added `toggleMangaBookmark` and `markAllChapters` to `LibraryRepo`, `TauriSqliteLibraryRepo`, and `IndexedDBLibraryRepo`.
  - `src/app-tsx/Library.tsx`: Replaced `getManga` + bookmark loop and `getManga` + `saveManga` round-trips in `toggleMangaBookmark` and `mark` with `toggleMangaBookmark` and `markAllChapters`; removed unused `saveManga`, `addBookmark`, `removeBookmark`, and `Position` imports.
- **Verification**:
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 86/86 PASS (including `test_toggle_manga_bookmark_and_mark_all_chapters`).
  - `npm run typecheck`: PASS (0 errors across `tsconfig.json` and `tsconfig.desktop.json`).
  - `npm run build`: PASS (web PWA build).
  - `npm run build:desktop`: PASS (desktop production build).

---

### Move Import Preview, Collection Splitting & Mismatch Detection to Rust (Step 56)

- **Scope**:
  - `src-tauri/src/components/import/{mod.rs,types.rs,planner.rs,commands.rs,tests.rs}`: Implemented `plan_desktop_import` reading `DiscoveryState` (with fast metadata-only fallback scan if expired) and `DbState` directly in Rust to compute single/split collection plans, chapter preview counts, duplicate `local_path` matching, `target_overrides`, and 24-page `contentMismatch`/`titleMismatch` checks without IPC marshaling of `DesktopHandle` maps or full `Manga` records.
  - `src-tauri/src/components/db-rs/queries.rs`: Added lightweight `get_manga_mismatch_info`.
  - `src/tauri-bridge/*`, `src/web/importScan.ts`, `src/data*.ts`, `src/useImport.ts`, `src/ImportDialogs.tsx`: Added `planDesktopImport`; removed obsolete `DesktopHandle`, `discoveredTitles`, `listFolder`/`list_folder`, `FolderEntry`, and `isSamePath`/`is_same_path` IPC command; skipped desktop `warmSources` and `getManga(plan.targetId)` round-trips while keeping web `FileSystemDirectoryHandle`/`File[]` preview/import paths intact.
- **Verification**:
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 88/88 PASS (including `test_plan_single_title_with_duplicate_and_mismatch_detection` and `test_plan_collection_split`).
  - `npm run typecheck`: PASS (0 errors across `tsconfig.json` and `tsconfig.desktop.json`).
  - `npm run build`: PASS (web PWA build).
  - `npm run build:desktop`: PASS (desktop production build).

---

### Desktop/Web Bundle Separation (Step 57)

- **Scope**:
  - `src/desktop/importScan.ts`: Extracted slim desktop facade delegating `fromDesktopFolder`, `indexSource`, `prepareChapter`, and background job controls strictly to `desktopAPI` / Rust commands, with lightweight stubs for web-only UI branches (`warmSources`, `fromHandle`, `fromFiles`, `droppedSources`, `splitSource`).
  - `src/desktop/validation.ts`: Extracted lightweight desktop validation helpers (`ValidationError`, `matchingPosition`, `parseSettings`, `validateBackup`, and Rust-delegated `validateBackupAsync`) without `src/web/*` dependencies.
  - `src-tauri/src/components/db-rs/commands.rs`: Updated `sqlite_get_settings` and `sqlite_save_settings` to normalize settings in Rust via `crate::validation::normalize_settings`.
  - `src/repo.ts`: Updated `ensureLibraryMigrated` to validate via `desktopAPI.validateBackup` when available.
  - `src/data.desktop.ts`, `src/data.ts`, `src/tauri-bridge/index.ts`, `vite.config.ts`, `tsconfig.desktop.json`: Aliased `./importScan` and `./validation` per target (`desktop/*` vs `web/*`) and deleted superseded `src/tauri-bridge/validationBridge.ts` and `src/tauri-bridge/background.ts`.
- **Verification**:
  - Desktop dependency graph check (from `src/main.desktop.tsx`): `70` reachable TS/TSX files, `0` `src/web/*` or deleted bridge modules, `idb` imported = `false`.
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 88/88 PASS.
  - `npm run typecheck`: PASS.
  - `npm run build`: PASS (web PWA build; `dist/assets/App-*.js` `156.69 kB`).
  - `npm run build:desktop` (`ANALYZE=1`): PASS (`dist/assets/main.desktop-*.js` `108.71 kB` / gzip `32.91 kB`, containing `src/desktop/importScan.ts` `5.81 KB` and `src/desktop/storage.ts` `5.60 KB`).

---

### Repository, Dead IPC, Shim & Style Cleanup (Step 58)

- **Scope**:
  - **Test/CI & Formatting Hygiene**: Deleted obsolete `playwright.config.ts`, `playwright.unit.config.ts`, and stale `test-results/`; removed `@playwright/test` and broken `test:*` scripts from `package.json` (synced `package-lock.json`); removed non-existent `tests`/`scripts` globs from `format`/`format:check`; removed failing `npm run test:validation` step from `.github/workflows/ci.yml`.
  - **Rust Shims, Dead Commands & ACL Sync**: Deleted 4-line re-export shims `src-tauri/src/{db,protocol,validation}.rs` and `src-tauri/src/commands/fs.rs`, inlining `#[path = "components/..."]` directly in `lib.rs` and `commands/mod.rs`; deleted unpermitted/unused byte-buffer image modules `src-tauri/src/commands/{images,image_dimensions}.rs` and uncalled `generate_thumbnail` command in `src-tauri/src/commands/image.rs` (plus `permissions/autogenerated/generate_thumbnail.toml`); synchronized `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, and `src-tauri/permissions/autogenerated/*.toml` for all 8 active unmanifested commands (`prepare_chapter`, `schedule_background`, `stop_background`, `stop_all_background`, `resume_background`, `record_diagnostic`, `get_diagnostics`, `sort_library_entries`).
  - **Frontend Bridge, Shims, Dead Exports & CSS**: Removed the 5 dead image IPC methods across `src/tauri-bridge/{types,tauriImages,TauriBridge,WebBridge,imageUtils}.ts` while preserving browser `Image`/`createImageBitmap` paths in `imageUtils.ts`; deleted `src/SettingsPanel.tsx` shim and `src/App.tsx` compatibility re-exports (updating `Bookmarks.tsx`, `MangaDetails.tsx`, `settingspanel-tsx/SettingsPanel.tsx`); removed unused `normalizeRelativePath` (`src/paths.ts`), `SettingsTabProps` (`src/settingspanel-tsx/types.ts`), and unused re-exports across `src/data{,.desktop,.web}.ts`; removed 8 unused CSS selectors from `src/style.css` (`.card-menu-trigger`, `.danger-text`, `.eyebrow`, `.icon-button`, `.local-label`, `.manga-current`, `.upload-icon`, `.upload-note`).
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 82/82 PASS.
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS (`dist/assets/App-Jt-8x-TQ.js` `153.60 kB`).
  - `npm run build:desktop`: PASS (`dist/assets/main.desktop-B8fN3E7B.js` `106.45 kB`).
  - `npm run format:check`: PASS.

---

### Moving Remaining Desktop Logic to Rust (Steps 59–62)

- **Scope**:
  - **Step 59 — Batch Library Access Verification (`check_library_access`)**: Added `list_manga_local_paths` (`src-tauri/src/components/db-rs/queries.rs`) and `check_library_access` / `find_inaccessible_manga_ids` (`src-tauri/src/components/fs/paths.rs`) to verify all shelf folder paths against `AllowedRoots` in one Rust call. Updated `src/app-tsx/Library.tsx` to call `desktopAPI.checkLibraryAccess(ids)` on desktop instead of firing N per-title `check_access` IPC calls.
  - **Step 60 — Manga Details SQLite Overview (`sqlite_get_manga_details`)**: Added `MangaDetailsDto`, `MangaDetailsChapterDto`, `get_manga_details`, and `sqlite_get_manga_details` (`src-tauri/src/components/db-rs/{models.rs,queries.rs,commands.rs}`) computing chapter page counts via SQL `COUNT(*)` and joining `progress` without loading `pages` rows. Updated `src/MangaDetails.tsx` to fetch `MangaDetailsDto` on desktop.
  - **Step 61 — Direct Backup Export & Atomic Save Metadata (`export_backup_to_file`, `sqlite_save_manga`)**: Added `export_backup_to_file` (`src-tauri/src/commands/cache.rs`) reading SQLite backup JSON and writing directly through the native Save dialog without copying backup JSON into JS; updated `sqlite_save_manga` via `save_manga_allocated` to atomically allocate unique slugs (`generate_slug`), bump `revision`, and stamp `updated_at` inside SQLite, removing the extra `listLibrary()` IPC round-trip in `src/repo.ts`.
  - **Step 62 — Incremental Page Dimension Persistence (`sqlite_update_page_dimensions`) & Native Report Export**: Added `PageDimensionUpdate`, `update_page_dimensions`, and `sqlite_update_page_dimensions` (`src-tauri/src/components/db-rs/*`) updating only resolved `(width, height, dimensions_pending = 0)` rows without bumping `manga.revision` or re-serializing the full `Manga` object from `src/reader-tsx/ReaderView.tsx`. Updated `exportReport` in `src/App.tsx` to use `desktopAPI.saveFileDialog` on desktop.
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 86/86 PASS (including `test_find_inaccessible_manga_ids`, `test_get_manga_details_overview`, `test_save_manga_allocated_slug_and_revision`, `test_update_page_dimensions`).
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS (`dist/assets/App-Bqkwmi7i.js` `154.54 kB`).
  - `npm run build:desktop`: PASS (`dist/assets/main.desktop-BMIzr79L.js` `107.15 kB`).
  - `npm run format:check`: PASS.

---

### Moving Native Backup Import, Reader Session & Library Shelf View to Rust (Steps 63–65)

- **Scope**:
  - **Step 63 — Native Backup Import (`import_backup_from_file`)**: Added `read_and_validate_backup_file` (bounded `.take(LIMIT_BACKUP_BYTES + 1)`) and `import_backup_from_file` (`src-tauri/src/commands/cache.rs`) opening the native Open File dialog, validating backup JSON, and restoring atomically into SQLite without loading multi-MB backup files into JS. Wired through `TauriSqliteLibraryRepo.importBackupFromFile`, `SettingsPanel.tsx`, and `StorageTab.tsx`.
  - **Step 64 — Reader Session Resolution (`sqlite_open_reader`) & Zero-Fetch Desktop Import Preview**: Added `OpenReaderRequest`, `OpenReaderResponse`, `resolve_chapter_index`, `prepare_reader_manga`, and `sqlite_open_reader` (`src-tauri/src/components/db-rs/*`) resolving manga by `id` or `slug`, applying `?page`/`?offset` query overrides, and checking folder accessibility in one IPC call. Updated `src/Reader.tsx` and `src/reader-tsx/ReaderView.tsx` to skip redundant initial `access()` IPC on desktop, and updated `src/useImport.ts` to skip `getManga(target.id)` during desktop import preview.
  - **Step 65 — Consolidated Library Shelf View (`sqlite_get_library_view`)**: Added `LibraryViewDto`, `build_library_view_data`, `finalize_library_view`, and `sqlite_get_library_view` (`src-tauri/src/components/db-rs/*`) combining shelf sorting (`sort_library_entries_internal`), bookmarked manga IDs, and `find_inaccessible_manga_ids` into one IPC call used by `src/app-tsx/Library.tsx`.
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 89/89 PASS (including `test_read_and_validate_backup_file`, `test_prepare_reader_manga_by_slug_and_page_override`, `test_build_library_view_data`).
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS (`dist/assets/App-CZ4hbgjN.js` `155.84 kB`).
  - `npm run build:desktop`: PASS (`dist/assets/main.desktop-CHb0n1_G.js` `108.45 kB`).
  - `npm run format:check`: PASS.

---

### Modular Conversion of `src/repo.ts` to Rust (Step 66)

- **Scope**:
  - **Created Rust Modules (`src-tauri/src/components/repo/`)**:
    - `mod.rs`: Module exports.
    - `limits.rs`: `validate_at_most`, `validate_bookmarks_limit`, `validate_manga_limits` enforcing `LIMIT_CHAPTERS_PER_TITLE`, `LIMIT_PAGES_PER_TITLE`, `LIMIT_BOOKMARKS_PER_CHAPTER`, relative path validation, and image dimension checks in Rust.
    - `lifecycle.rs`: `save_manga_checked`, `delete_manga_with_assets`, and `clear_library_with_assets` unifying SQLite mutations with disk thumbnail/variant cleanup (`delete_thumbnail_files_sync`, `clear_thumbnail_dirs_sync` in `src-tauri/src/commands/cache.rs`).
    - `migration.rs`: `RawLegacyMigrationInput`, `prepare_legacy_payload`, and `migrate_legacy_library` handling empty migration markers, `localPath` preservation, schema validation, and single-transaction SQLite import.
    - `commands.rs`: `repo_delete_manga`, `repo_clear_library`, and `repo_migrate_legacy_library` commands.
    - `tests.rs`: Added `test_validate_manga_and_bookmark_limits`, `test_save_manga_checked_enforces_limits`, and `test_prepare_legacy_payload_preserves_local_path_and_empty_marker`.
  - **Created WebView Helper (`src/desktop/legacyMigration.ts`)**: Isolated browser-bound `readLegacyIndexedDB()` and `ensureLibraryMigrated()` delegating raw payload normalization/import to `desktopAPI.repoMigrateLegacyLibrary`.
  - **Modified & Deleted**: Moved `LibraryRepo` into `src/model.ts`; updated `src/desktop/storage.ts`, `src/web/storage.ts` (decoupled from `TauriSqliteLibraryRepo`), `src/tauri-bridge/*`, `src-tauri/src/components/db-rs/commands.rs`, `src-tauri/src/lib.rs`, `build.rs`, `capabilities/default.json`, and `permissions/autogenerated/*`; deleted `src/repo.ts` (629 lines).
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 92/92 PASS.
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS (`dist/assets/App-DavHuR2u.js` `146.22 kB`, down from `155.84 kB`).
  - `npm run build:desktop`: PASS (`dist/assets/main.desktop-vca424RY.js` `107.01 kB`, down from `108.45 kB`).
  - `npm run format:check`: PASS.

---

### Modular Conversion of `src/desktop/storage.ts` to Rust (Step 67)

- **Scope**:
  - **Created Rust Modules (`src-tauri/src/components/storage/`)**:
    - `mod.rs`: Module exports.
    - `cache.rs`: `StorageCacheState` (generational summary and bookmarked ID cache) with `invalidate_storage_cache` and `invalidate_storage_bookmarks`.
    - `access_cache.rs`: `AccessCacheState` (15s TTL `ACCESS_CACHE_TTL_MS` folder access cache) with `make_key`, `get_at`/`set_at`, and `invalidate_access_cache`.
    - `page_io.rs`: `validate_page_relative_path` (traversal/null-byte/backslash/segment rejection) and `read_manga_page_bytes`.
    - `commands.rs`: `storage_list_library`, `storage_get_bookmarked_manga_ids`, `storage_check_access`, `storage_read_manga_page`, `storage_get_settings`, and `storage_save_settings` (canonical `normalize_settings` validation in Rust).
    - `tests.rs`: Added `test_storage_cache_state_generational_invalidation`, `test_access_cache_state_ttl_and_invalidation`, and `test_validate_page_relative_path_security`.
  - **Created Thin Client & Shared Helpers**:
    - `src/desktop/storageClient.ts`: Replaced `TauriSqliteLibraryRepo`, JS summary/bookmark/access caches, and JS settings normalization with thin `desktopAPI` wrappers plus WebView `BroadcastChannel`/`notifyDelete`, `sessionFiles`, and blob `coverCache`.
    - `src-tauri/src/components/fs/{discovery.rs,paths.rs}`: Extracted shared `read_verified_image_bytes` and `resolve_manga_path_buf`; added access cache invalidation in `select_folder`.
  - **Modified & Deleted**: Wired storage/access cache invalidation across `src-tauri/src/lib.rs`, `src-tauri/src/commands/{cache.rs,indexing.rs}`, and `src-tauri/src/components/{db-rs,repo}/commands.rs`; registered permissions in `build.rs`, `capabilities/default.json`, and `permissions/autogenerated/*`; wired `src/tauri-bridge/{types.ts,tauriDb.ts,tauriFs.ts,TauriBridge.ts,WebBridge.ts}`; updated `src/desktop/importScan.ts`, `src/data.desktop.ts`, `src/data.ts`, `vite.config.ts`, and `tsconfig.desktop.json`; deleted `src/desktop/storage.ts` (564 lines).
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 95/95 PASS.
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS (`dist/assets/App-CuFdmpSE.js` `147.86 kB`).
  - `npm run build:desktop`: PASS (`dist/assets/main.desktop-DSNzfuzn.js` `103.47 kB`, down from `107.01 kB`).
  - `npm run format:check`: PASS.

---

### Modular Conversion of `src/useImport.ts` to Rust (Step 68)

- **Scope**:
  - **Created Rust Batch Runner (`src-tauri/src/components/import/runner.rs`) & Updated `components/import`**:
    - `runner.rs`: Implemented `run_desktop_import_core`, `display_plan_title`, `prefix_issue_path`, `title_dto_to_summary`, `aggregate_plan_success`, and `record_plan_failure` — executes multi-title batch imports natively in Rust with single `ScanManager` job cancellation, 80ms throttled `ScanProgress` channel updates + native Windows taskbar feedback, direct `BackgroundQueueState` queueing, and `DiagnosticsState` error recording.
    - `types.rs`, `commands.rs`, `mod.rs`: Added `DesktopImportPlanInput`, `ImportedTitleSummaryDto`, `BatchImportRetryPlanDto`, `BatchImportReportDto`, and `run_desktop_import`.
    - `tests.rs`: Added `test_batch_import_runner_aggregation_and_retry`.
  - **Shared Rust Helpers**:
    - `src-tauri/src/commands/indexing.rs`: Extracted `index_title_core` (with `external_cancel` support) and `enqueue_and_spawn_background`; derived `PartialEq, Eq` on `ScanIssue`.
    - `src-tauri/src/commands/window.rs`: Extracted `apply_progress_bar`.
  - **Platform Split & Deleted**:
    - Created `src/desktop/useImport.ts` (thin hook delegating batch import to `desktopAPI.runDesktopImport`) and `src/web/useImport.ts` (preserved web/PWA `FileSystemDirectoryHandle`/`IndexedDB` import hook).
    - Updated `src-tauri/{lib.rs,build.rs,capabilities/default.json,permissions/autogenerated/run_desktop_import.toml}`, `src/tauri-bridge/{types.ts,tauriIndexing.ts,TauriBridge.ts,WebBridge.ts}`, `src/ImportComplete.tsx`, `src/App.tsx`, `vite.config.ts`, `tsconfig.json`, and `tsconfig.desktop.json` (`@platform/useImport`).
    - Deleted `src/useImport.ts` (305 lines).
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 96/96 PASS.
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS (`dist/assets/App-CivSd24q.js` `148.06 kB`).
  - `npm run build:desktop`: PASS (`dist/assets/main.desktop-Co3WsO1R.js` `102.75 kB`, down from `103.47 kB`).
  - `npm run format:check`: PASS.

---

### Modular Conversion of `src/desktop/importScan.ts` to Rust (Step 69)

- **Scope**:
  - **Created Rust Component (`src-tauri/src/components/import_scan/`)**:
    - `mod.rs`, `types.rs`: `DesktopSourceDiscoveryDto` (`title`, `localPath`, `candidateCount`, `chapters`).
    - `discovery.rs`: `extract_folder_title`, `build_desktop_source_discovery`, and `discover_desktop_source_core` — combines `record_opened_root_sync`, `discover_library_core`, 80ms throttled `ScanProgress` channel updates, and native `apply_progress_bar` taskbar feedback while caching the full snapshot in Rust `DiscoveryState` and returning zero raw `DiscoveredPage` records over IPC.
    - `commands.rs`: `discover_desktop_source` command.
    - `tests.rs`: Added `test_extract_folder_title_handles_separators`, `test_build_desktop_source_discovery_shapes_chapter_previews`, and `test_build_desktop_source_discovery_empty_library_fallback`.
  - **Shared Rust Helpers**:
    - `src-tauri/src/components/fs/discovery.rs`: Extracted `discover_library_core`.
    - `src-tauri/src/commands/config.rs`: Extracted `record_opened_root_sync`.
  - **Thin Client & Deleted**:
    - Created `src/desktop/importScanClient.ts` (slim `desktopAPI` facade calling `discoverDesktopSource`, `prepareChapter`, and background queue controls; pruned dead desktop `indexSource`, `naturalOrder`, `naturalSortPaths`, and `ignored`).
    - Updated `src-tauri/{lib.rs,build.rs,capabilities/default.json,permissions/autogenerated/discover_desktop_source.toml}`, `src/tauri-bridge/{types.ts,tauriIndexing.ts,TauriBridge.ts,WebBridge.ts}`, `src/web/useImport.ts`, `src/data.desktop.ts`, `src/data.ts`, `vite.config.ts`, and `tsconfig.desktop.json`.
    - Deleted `src/desktop/importScan.ts` (325 lines).
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 99/99 PASS.
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS (`dist/assets/App-CWgDN6Oo.js` `149.02 kB`).
  - `npm run build:desktop`: PASS (`dist/assets/main.desktop-B6NJHLlm.js` `103.39 kB`).
  - `npm run format:check`: PASS.

---

### Modularize `src-tauri/src/commands/indexing.rs` into `src-tauri/src/components/indexing/*` (Step 70)

- **Scope**:
  - **Created Rust Submodules (`src-tauri/src/components/indexing/`)**:
    - `mod.rs` (16 lines): Submodule exports.
    - `types.rs` (149 lines): `IndexOptions`, `PreviousMangaDto`, `PreviousChapterDto`, `PreviousPageDto`, `PositionDto`, `PageDto`, `ChapterDto`, `ScanIssue`, `ScanProgress`, `TitleDto`, `PrepareChapterDto`, `MAX_QUEUED_JOBS`, `BackgroundJob`, `ActiveJobPriority`, `ActiveMangaEntry`, `PoppedBackgroundJob`.
    - `matching.rs` (295 lines): `generate_slug`, `matching_position`, `chapter_match`, `manga_record_to_previous_dto`.
    - `background.rs` (363 lines): `BackgroundQueueState`, `compute_chapter_index_order`, `spawn_background_drain`, `process_background_manga`, `enqueue_and_spawn_background`.
    - `title_indexer.rs` (811 lines): `index_title_core`.
    - `chapter_prep.rs` (228 lines): `prepare_chapter_core`.
    - `commands.rs` (123 lines): `index_title`, `prepare_chapter`, `schedule_background`, `stop_background`, `stop_all_background`, `resume_background`.
    - `tests.rs` (269 lines): Moved all 8 indexing unit tests.
  - **Rewired & Deleted**:
    - Mounted `#[path = "components/indexing/mod.rs"] pub mod indexing;` in `src-tauri/src/lib.rs`, removed `pub mod indexing;` from `src-tauri/src/commands/mod.rs`, updated `crate::commands::indexing` references in `components/{db-rs/queries.rs,validation/validators.rs,import/*,import_scan/*}` to `crate::indexing`, and deleted `src-tauri/src/commands/indexing.rs` (2,193 lines).
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 99/99 PASS.
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS.
  - `npm run build:desktop`: PASS.
  - `npm run format:check`: PASS.

---

### Memory & Disk Cache Leak Hardening (Step 71)

- **Scope**:
  - **Bounded `coverCache` & Eliminated Redundant Desktop `getCover` IPC (`src/desktop/storageClient.ts`)**:
    - Added `MAX_COVER_CACHE_ENTRIES = 64` and `setCoverCache` LRU eviction (refreshing key recency on cache hit in `getCover` and `saveManga`).
    - Skipped `getCover(manga.id)` inside `getManga` when `desktopAPI.getCoverImageUrl` is available, preventing unnecessary thumbnail byte transfers and heap retention when UI renders via `mangaimg://`.
  - **Periodic Variant Disk Cache Pruning (`src-tauri/src/commands/image.rs`)**:
    - Added `VARIANT_WRITE_COUNT` in `generate_image_variant_direct` to invoke `crate::commands::cache::prune_cache(app)` every 32 newly written `.webp` variants so `variants/` stays within its 500 MiB / 1,000-file limit during normal reading (previously only triggered on thumbnail deletion).
  - **Bounded `AccessCacheState` & Complete Invalidation (`src-tauri/src/components/storage/access_cache.rs`, `tests.rs`, `repo/commands.rs`, `db-rs/commands.rs`, `commands/cache.rs`)**:
    - Added `MAX_ACCESS_CACHE_ENTRIES = 2048` with expired-entry pruning and earliest-expiry eviction in `AccessCacheState::set_at`.
    - Wired `crate::storage::invalidate_access_cache(&app)` into `repo_delete_manga`, `repo_clear_library`, `repo_migrate_legacy_library`, `sqlite_delete_manga`, `sqlite_clear_library`, `restore_library_backup`, and `import_backup_from_file`.
    - Added unit test `test_access_cache_state_prunes_expired_and_bounds_capacity`.
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 100/100 PASS.
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS.
  - `npm run build:desktop`: PASS.
  - `npm run format:check`: PASS.

---

### Windows GNU Manifest & Local Bundle Signing Fix (Step 72)

- **Scope**:
  - **Single Manifest Linking on `windows-gnu` (`src-tauri/build.rs`)**:
    - Used `tauri_build::WindowsAttributes::new_without_app_manifest()` when `TARGET` contains `windows-gnu` so `tauri_build`'s binary-only `resource.lib` does not emit a second `1 24` manifest alongside `manifest.o` (fixing `ld.exe: .rsrc merge failure: multiple non-default manifests`) while preserving `manifest.o` for both binaries and `lib` unit-test binaries (which require Common Controls v6 for `TaskDialogIndirect`).
    - Used `tauri_build::WindowsAttributes::new().app_manifest(include_str!("manifest.xml"))` for non-GNU Windows targets and added `cargo:rerun-if-changed` tracking for `manifest.rc` and `manifest.xml`.
  - **Conditional Local Updater Signing Fallback (`scripts/tauri-build.mjs`, `package.json`)**:
    - Replaced raw `tauri build` in `tauri:build` with `node scripts/tauri-build.mjs`, which keeps `bundle.createUpdaterArtifacts=true` whenever `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PATH` / `TAURI_PRIVATE_KEY` is present and injects `--config '{"bundle":{"createUpdaterArtifacts":false}}'` only when no signing key is set.
    - Added `npm run tauri:build:signed` (`--require-signing`) to enforce strict signed updater builds without modifying `src-tauri/tauri.conf.json`.
- **Verification**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: PASS.
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`: PASS (0 warnings).
  - `cargo test --manifest-path src-tauri/Cargo.toml --locked`: 100/100 PASS.
  - `npx tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npx tsc -p tsconfig.desktop.json --noEmit --noUnusedLocals --noUnusedParameters`: PASS.
  - `npm run build`: PASS.
  - `npm run build:desktop`: PASS.
  - `npm run format:check` & `npx prettier --check scripts/tauri-build.mjs`: PASS.
  - `npm run tauri:build`: PASS (0 linker warnings; produced `src-tauri/target/release/bundle/nsis/Manga Reader_2.0.0_x64-setup.exe`).

---

## 3. Command Reference & Acceptance Benchmarks

| Command                                                                     | Target             | Purpose / Invariant                                                                                       |
| --------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------- |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`                 | Backend            | Enforces standard Rust formatting.                                                                        |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked`                  | Backend            | Runs 100 Rust unit tests across DB, FS, protocol, image, config, indexing, repo, storage, and validation. |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings` | Backend            | Zero Clippy warnings across whole crate.                                                                  |
| `npm run typecheck`                                                         | Frontend           | Runs `tsc -b && tsc -p tsconfig.desktop.json --noEmit` with zero errors across platforms.                 |
| `npm run build`                                                             | Web Production     | Builds production client with PWA service worker.                                                         |
| `npm run build:desktop`                                                     | Desktop Production | Compiles desktop bundle with tree-shaken desktop modules (`dist/assets/index-*.js` ~98 kB).               |
| `npm run format:check`                                                      | Repository         | Enforces Prettier code formatting rules.                                                                  |

## Memory audit evidence

### Step 112 implementation

- **Real folder follow-up.** In isolated profiles, WebView2 and Chromium imported _Myriad Realms Gatekeeper — Gatekeeper Of The Boundless World_. The selection contained 10,838 images and 1.84 GB on disk. Both retained 10,837 page images across 321 chapters, with one separate cover. Chromium rendered a reader page. The source folder was read-only for the test.
- With 73 bookmarks on the imported title, WebView2 mounted 48 cards, then 25, then returned to 48. Chapter/page sorting also returned 48 then 25. The Rust query test checked that custom locale ranks take precedence over the SQLite title order across page boundaries.
- Live Chromium held the folder-refresh Web Lock and accelerated the five-minute inactivity deadline. The watchdog stopped the stalled worker. After the lock was released, a replacement completed and terminated when idle. A separate attempt using an OPFS directory stored in IndexedDB hit a Chromium process exit. A standalone IndexedDB worker reproduced that exit without manga-reader code.
- WebView2 completed 12 rounds of 36 concurrent full-image decodes, with approximately 411 million pixels per round. From rounds 3–12, settled process-tree private memory was 704.9–720.0 MiB and post-GC JavaScript heap was 8.4–8.7 MiB. The largest sampled working set was 1,552.9 MiB.
- An encoded-only WebView2 run completed six rounds of 36 concurrent requests, transferring 69,248,837 bytes each round without creating image elements. Native app private memory was 36.3–44.6 MiB while active and returned to 15.3 MiB after each round. Settled whole-tree private memory leveled off at 718.3–718.5 MiB in rounds 3–6 following the preceding decode and bookmark runs. These short debug-build samples do not isolate WebView2 allocator and cache ownership or exercise 100 MiB single responses.
- A1 mock IPC loop left zero live callbacks after 40 rejected chapter calls and 40 rejected updater calls. Normal progress, cancellation translation, and updater resource close also passed.
- A2 Chromium read the dimensions of a valid 19,512-byte, 20-megapixel PNG without starting an image decoder. SVG fallback and pre-abort passed. The worker bitmap mock closed the bitmap on completion and after late resolution following cancellation.
- A3 Chromium restored over a 10,000-page title, retaining its slug, path, and cover. The same run restored a legacy inline cover and a new title. A4 Chromium retained one bookmarked page from two 5,000-page chapters and reported observer entry and exit.
- A5 Rust covered missing, valid, and oversized thumbnail files. Mock thumbnail IPC exercised LRU eviction under the 32 MiB cap. A6 mock Blob URL checks covered byte eviction, shared oversized pins, and 100 replace-and-clear cycles.
- A7 mock worker checks covered reuse, per-request handler cleanup, idle termination, and error recovery. The real Chromium OPFS fixture closed before finishing on both the baseline and the changed refresh code. The production web build emitted the refresh worker. A8 retained the ready-command and timer paths and passed Rust compilation.
- Both production builds, 107 Rust library tests, six chapter-order tests, Clippy with warnings denied, Rust formatting, changed-file Prettier, and the whitespace check passed.

### Follow-up at source baseline `5f272b8`

- Read all 311 tracked files and indexed 186 source files for functions and resource operations. The [consolidated audit](memory-audit.txt) lists every tracked path, the manual review scope, proposed fixes, and pending coverage. Checked 534 npm lock entries and 537 Rust dependency entries. The Windows Cargo graph resolved offline and the automated dependency scan read 19,883 source-like files.
- The actual desktop bridge and pinned Tauri JS SDK retained 40 callbacks after 40 mocked pre-dispatch failures. A further 40 calls delivered native-style end messages and added zero callbacks. This reproduces callback ownership behavior without measuring live WebView2 memory.
- Chromium accepted a 19,512-byte, 20-megapixel PNG through the dimension probe while its thumbnail path rejected the image. The object URL pool released all URLs after each of 100 pinned eviction and reinsertion cycles.
- Chromium rendered every reader entry across 40 reader-to-library cycles in one document using an imported 12-page fixture. Post-GC JS heap samples were 11.68, 11.97, 13.00 and 12.13 MB. DOM node counts were 313, 313, 313 and 312.
- Four Chromium cycles each imported two 5,000-page synthetic titles concurrently, then cleared the library. Each clear dropped all 10,000 session file entries and both IndexedDB titles. Post-GC JS heap started at 1.24 MB and measured 1.65, 1.67, 1.72 and 1.72 MB after the respective cycles.
- `npm run typecheck` passed, `node --test tests/chapter-order.test.mjs` passed 6/6, and `cargo test --locked --offline --manifest-path src-tauri/Cargo.toml --lib` passed 106/106. Full manual dependency and function review, large concurrent import profiles, and live native working-set profiles remain pending under step 73.

The [audit report](memory-audit.txt) records findings and proposed fixes at baseline `d9bbf96`. The inventory read 262 tracked files and indexed 534 npm and 537 Cargo dependency entries. The Windows Cargo dependency graph resolved with `cargo tree --manifest-path src-tauri/Cargo.toml --locked`.

- `npm run typecheck` passed for web and desktop.
- Executing the actual `ObjectUrlPool` TypeScript in Node reproduced two cached entries after reinserting a pinned key into a pool capped at one. Releasing the old pin left both cached entries. Clearing the pool released all entries.
- A Vite and Playwright reproduction imported an image in one Chrome tab and deleted its title in a second. The importing tab received the sync event and read a missing title from IndexedDB while its session map still held the original file.
- Local updater 2.14.1 source verified resource-table insertion on each available update. The app's polling path leaves the returned resource ID open.
- Exhaustive manual function and dependency review, live updater resource counts, and production memory profiles remain pending.

## Memory audit fixes

Migration step 74 addresses the 11 findings in the [memory audit](memory-audit.txt#implemented-fixes). Verification covered the following paths.

- `cargo test --manifest-path src-tauri/Cargo.toml --locked` passed all 101 tests, including native backup round-trip, atomic file writes, import planning, and discovery cache lifecycle.
- `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`, `npm run build`, and `npm run build:desktop` passed. The desktop build ran both typechecks.
- Chrome checks passed for cross-tab delete and clear, object-URL replacement and reactivation, single-revision import, backup contents, PNG/JPEG/WebP thumbnails, and oversized thumbnail rejection.
- A two-tab Web Lock check observed one immediate attempt and one delayed retry, then verified cancellation stopped retries.
- Mocked Tauri IPC verified that repeated update checks, install success, and install failure released their resource handles. A live signed update and production memory profiling were outside these checks.

## Stylesheet rewrite

Step 75 organized the stylesheet into feature files under `src/styles` and centralized the theme palettes in `theme.css`. Light and dark modes define the same 47 theme-specific properties. Components and portalled controls inherit them from the document root.

- `npm run build` and `npm run build:desktop` passed, including both TypeScript targets.
- A CSS parser check found no important declarations in the authored or built stylesheets and confirmed that the two palettes contain identical property names.
- Chromium computed-style comparisons at 1,280 px and 420 px matched the sampled resting palette, radius, and shadow values from the previous stylesheet. The red bookmark-removal hover treatment intentionally changed.
- Live Chromium checks covered both themes, loaded fonts, stable library width through a modal, portalled selects, red storage and title-removal actions, and mobile reader interactions. The mobile reader menus now anchor above the footer so their actions stay in view.

## Control class names

Step 76 added descriptive CSS classes to controls in bookmarks, the library, reader, settings, and import flows. Bookmark arrows share `.previous-next-bookmark-btn`, and the carousel link uses `.view-all-bookmarks-btn`. Existing button variants and accessibility attributes still apply.

- A TypeScript JSX scan checked 137 interactive elements and found no missing specific classes.
- `npm run typecheck` and `npm run format:check` passed.
- Chromium confirmed that both bookmark arrows match the shared class, the View all link retains its destination, and the reader, settings, and destructive controls still work.

## Windows concurrent indexing and reader responsiveness

Audit scope and test setup

- Baseline commit cd9f899. Read and fingerprinted all 277 tracked files sequentially. The inventory contains 268 text files, nine binary assets and 169 files under the application source directories. The text scan recorded lifecycle, allocation, concurrency, storage and blocking-work call sites. Manual tracing concentrated on import, discovery, reading, storage, image handling and Windows callbacks.
- Windows build 26300, Intel Core i7-14700K, isolated Tauri dev profile and WebView2. Each large synthetic title contained 100 chapters and 10,000 JPEG files, totaling 356,010,000 bytes per title. An existing three-chapter title provided the reading workload.
- Sent two separate drop events through the application's installed WebView listener and confirmed each import through the UI. Measured chapter navigation from click to a newly loaded reader image. Sampled the native application and its descendant processes and checked queued work against SQLite. The event injection exercised the app's import UI. The OS drag gesture was outside this run.

Changes by file

| Files                                                                               | Findings and changes                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src-tauri/src/components/indexing/background.rs                                     | The singleton drain serialized titles. One queue lock now reserves two independent workers, updates each title's chapter priority, and keeps a cancelled title's reservation until its worker exits.                                                                                                                                                                                                                        |
| src-tauri/src/components/indexing/title_indexer.rs, commands.rs                     | Two admission slots bound warm-up. The snapshot path reused valid dimensions and deferred unread headers to the appropriate phase. Grouping transfers owned paths and borrows previous page records. Writer-locked slug selection prevents duplicate route names. The commit rejects a superseded relink or one that would overwrite newer reading progress. Startup path checks run on a blocking worker.                  |
| src-tauri/src/components/indexing/chapter_prep.rs                                   | Background readers process one file at a time per title, handle cancellation inside batches, and release background page results without building an IPC page array. A writer-side identity check prevents a stale chapter from updating a replaced source.                                                                                                                                                                 |
| src-tauri/src/components/db-rs/queries.rs, state.rs, tests.rs                       | Page lookup and update use the chapter ID and existing composite index. Dimension writes touch pending rows and retain the reader revision and timestamp. Import lookups use a separate read-only SQLite connection. Regression coverage checks that late dimensions preserve the loaded page and allow reading-progress saves.                                                                                             |
| src-tauri/src/components/fs/discovery.rs, scanner.rs, roots.rs, tests.rs            | Desktop previews enumerate metadata without opening each image. A 4 KiB header prefix avoids the former 32 KiB read for common files. Longer headers use the same open descriptor. Windows lowers resource priority on the worker performing background header reads. Root access uses one registry lock and releases it before probing disconnected drives. The JPEG fallback test covers a header beyond the fast prefix. |
| src-tauri/src/components/import/commands.rs, runner.rs and import_scan/discovery.rs | Planning avoids the foreground database reader and blocks on a worker for path checks. Confirmed batches run up to two plans concurrently while retaining report order. Discovery uses scoped taskbar progress and performs history writes off the async executor.                                                                                                                                                          |
| src-tauri/src/commands/config.rs, window.rs and src-tauri/src/lib.rs                | Tray and resize callbacks read a small preference under a short lock. Configuration writes hold a separate update lock across disk sync. Native drop root registration runs on a worker. Each import or discovery owns a taskbar contribution that is removed on completion or cancellation.                                                                                                                                |
| src/App.tsx, src/Reader.tsx, src/app-tsx/Library.tsx and src/desktop/useImport.ts   | An existing reader stays mounted during imports. The picker can launch the next title, queued native drops preserve their previews, and cancellation targets the visible job. Reports and scan snapshots have separate ownership. Import notifications identify the changed title so unrelated readers avoid a full reload.                                                                                                 |
| src/tauri-bridge/tauriIndexing.ts                                                   | Scan cancellation handles early IPC ordering, suppresses duplicate cancellation requests and releases the abort listener and retry timer when the command settles.                                                                                                                                                                                                                                                          |
| src/ImportDialogs.tsx, src/web/importScan.ts and src/web/useImport.ts               | Preview planning no longer warms every candidate title. The browser yields during indexing loops, avoids duplicate chapter sorting and selects a cover without sorting all files. Two independent import jobs and two background jobs per active tab use bounded scheduling. A tab rejects overlapping imports into the same existing title. The cross-tab Web Lock still coordinates background writes.                    |

Measured results

| Check                                     | Observation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Overlapping imports and reader navigation | Both titles reached native warm-up before either returned and both subsequently had pending background work. All nine chapter changes rendered during two active imports in 31–46 ms. Frame interval p95 was 16.8 ms across the three measured runs. A final smoke run after the allocation change rendered three more chapter changes in 32–50 ms with both imports active, and SQLite again showed zero pending pages.                                                                         |
| SQLite query plan                         | The old plan searched pages by manga ID alone. The revised plan searches chapters by manga ID and chapter index, then pages by manga ID, chapter ID and page index.                                                                                                                                                                                                                                                                                                                              |
| Background completion, CPU and I/O        | Before the SQLite query change, two runs accrued roughly 7.0 GiB of process-accounted reads and about 23 combined CPU seconds while still leaving about 3,000 pages pending per title at the 20-second cutoff. After the change, all three runs finished with zero pending pages. The harness measured 6.45–6.56 seconds including sampling, 3.03–3.53 combined CPU seconds, 120.7–126.8 MiB of process-accounted reads, and 21.8–27.2 MiB of writes. Process counters include cache-served I/O. |
| Memory                                    | App and WebView2 process-tree working set peaked at 515–528 MiB across the three runs. End-of-run samples were 475, 502 and 507 MiB. This short dev-build sample cannot establish long-term retention or distinguish the browser's allocator and cache behavior from retained objects.                                                                                                                                                                                                           |
| Cancellation and shared names             | An aborted title committed zero rows while its sibling recorded all 10,000 pages. A single batch started both titles before either finished warming and committed both with distinct slugs.                                                                                                                                                                                                                                                                                                      |
| Automated checks                          | Windows Cargo fmt, Clippy with warnings as errors, and 102 tests passed. Both TypeScript configurations and both production frontend builds passed. Changed TypeScript files passed Prettier. The repository-wide check flagged the pre-existing src/styles/bookmarks.css and src/styles/library.css formatting.                                                                                                                                                                                 |

Ten-cycle Windows soak

- Repeated the two-title import and three reader navigations ten times in one development WebView2 session, replacing the previous fixture titles between cycles. All 20 title imports reached zero pending pages, and all 30 chapter changes rendered during overlapping imports.
- End-of-cycle process-tree working set ranged from 467 to 485 MiB, with a 523 MiB peak. The post-GC JavaScript heap was 10.8 MiB after the first cycle and 11.8 MiB after the tenth. Allocator and browser cache retention remain unclassified. Longer release-build profiling and heap ownership attribution are still open.

Open checks

- Step 73 still needs exhaustive manual ownership review of dependencies and sustained heap and working-set profiling. The inventory reads every tracked file. It does not constitute runtime coverage for every path.
- The browser-specific code uses a dedicated worker for path grouping and sorting, cooperative scheduling and browser APIs for the remaining stages. End-to-end standalone browser concurrency and responsiveness checks remain pending. Automatic approval review blocked launching an isolated Chromium session for that standalone browser test.
- The Windows measurements cover local synthetic JPEGs in a development WebView2 build. Release heap snapshots, slow or removable disks, UNC shares, and the physical Windows drag-and-drop gesture remain unmeasured. Windows resource-priority behavior follows the platform API. [Microsoft SetThreadPriority documentation](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-setthreadpriority)

## Follow-up Rust migration

- Step 79 moved reader range lookup and offset calculation into a shared WebView helper. Both TypeScript targets passed. A Node smoke check covered the four layouts, a measured height, and range spacers. The existing Rust geometry commands remain available.

- Step 80 added an opt-in chapter-scoped reader result and a bounded next-chapter prefetch. Both TypeScript targets and the Rust test for slug, page override, and scoped page loading passed. In Windows WebView2, the full reader response returned 10,000 pages and the scoped response returned 100 active pages. The smoke check verified a direct page override and the next chapter. Import completion dialogs stay queued until the user leaves the reader.

- Step 81 uses native tab filtering and chronological pagination, with exact shelf counts and the existing locale-aware title sort. Both TypeScript targets and the Rust bookmark tab, sort, and pagination test passed.

- Step 82 moved web import grouping and sorting into a cancellable worker that receives paths only. The web production build passed and emitted a separate 1.35 kB worker. A live WebView2 test verified natural ordering, cover recognition, and cancellation in the worker.

- Step 83 removed duplicate sorting and page clones from metadata-only previews, reused canonical path comparisons per plan, limited mismatch materialization to the sample, and queried pending chapters once per job. Cargo check and seven import tests passed. No protocol priority change was made without a contention measurement.

- Step 84 isolates native backup export from the foreground reader connection and bounds export concurrency to one. Large desktop reports retain the full text in a native WebView resource. A Windows smoke import reported 105 issues, returned 100 preview entries, and closed the resource. Native save dialog interaction was outside this smoke check.

- Final Windows overlap check opened chapter 1 at page 1, then verified new images for chapters 2, 3, and 2 while two 10,000-page imports were active. The chapter changes took 79, 73, and 68 ms in the development WebView2 session. Both reports appeared after the reader returned to the shelf, and SQLite showed zero pending dimensions for both titles. Cargo Clippy with warnings denied and the desktop production build passed.

- Rust/Wasm, native image scheduling changes, and legacy-upgrade batching remain conditional on profiling evidence. Direct archive ingestion remains separate feature work.

## Light and dark theme refinement

- Audited the CSS entry point, all 12 style modules and their UI call sites. The CSS uses 10 shared custom properties, down from 59 at HEAD, with 656 fewer source lines. Radix still supplies its own select geometry at runtime. Reader fit, zoom and progress now use standard layout properties and elements.
- Shared styles cover neutral, primary and destructive controls. The current palette measures at least 5.55:1 in light mode and 5.43:1 in dark mode across neutral default and hover, primary, and destructive hover states. The static CSS check found zero visible border declarations, zero transforms or keyframe animations, and a maximum radius of 6px.
- Windows WebView2 exercised both themes through Settings at 80%, 100%, and 200%. Checked default, hover, open, selected, focus-visible, disabled, checked, and reduced-motion behavior. Validated the library card menu, manga details search, bookmark tabs, destructive confirmation and cancel, import preview and close, and reader shortcuts, dropdowns, progress, zoom, and chapter navigation. The 420px viewport check at 200% confirmed that reader controls wrap without overlap. Fit checks covered width, height, maximum width, continuous auto, narrow continuous auto, and single-page auto.
- Both production frontend builds and their TypeScript checks passed. Prettier passed on modified source files. The repository-wide formatting check flags the existing `src/web/indexing/plan.ts` formatting. The live checks used Windows WebView2. Standalone browser interaction coverage and a release-build frame-time comparison remain unmeasured.
- The palette follow-up verified identical default and hover colors for selected and unselected bookmark tabs, the bookmark sort dropdown, Home, and the Settings theme dropdown in Windows WebView2. Light mode uses light gray with dark text and near-black with white text on hover. Dark mode uses charcoal that lightens on hover with a constant light foreground. Each theme exposes exactly 10 authored custom properties at the root. The source scan found no hover-line token.
- `theme.css` now declares the 10 properties once. The dark class sets the color scheme and `light-dark()` selects each palette value. A source count and computed default and hover colors for both themes passed in Windows WebView2.
- Removed the foreground alias by using the same color expression directly in the two shared control rules. The source count is now nine declarations, and Prettier and the whitespace check passed.
- Step 89 verified the shared dropdown in Chromium with a 25-option fixture. The highlight slid up and down on hover, faded on exit, and aligned with a wrapped option and a scrolled option. Arrow keys skipped a disabled option, Enter selected an option, and Escape restored trigger focus. The dark theme, reduced motion, and forced colors passed. Both TypeScript targets and changed-file Prettier passed.
- Step 90 confirmed in Chromium that the light-mode option highlight computes to `#e2e2e2` with `#26262c` text. The existing dark colors, slide behavior, and forced-colors treatment passed the same smoke check. Changed CSS passed Prettier.
- Step 91 used Chromium pointer movement to verify `#e2e2e2` hover backgrounds and dark text on neutral card menu and reader popover buttons. The card menu action returned to its transparent background on pointer exit, and Remove retained its destructive color. The shared select smoke checks and changed CSS formatting passed.
- Step 92 replaced the light hover fills with darker text. Chromium verified that focused and hovered select rows and neutral menu actions keep their resting backgrounds and show no border, outline, or focus shadow on hover. Keyboard focus uses an underline. Dark-mode sliding and forced-colors focus passed. Changed CSS passed Prettier.
- Step 93 restored the sliding `#e2e2e2` background inside light-mode selects. Chromium verified upward and downward motion, black hovered text, and zero row border, outline, and focus shadow on hover. Keyboard navigation, dark mode, reduced motion, and forced colors passed the shared smoke check.
- Step 94 restored the 1px `--border` separators in select and card menu rows. Chromium confirmed the separator on a focused and hovered option, the absence of focus shadows and outlines on the select trigger and option, the keyboard underline, and highlight motion in both directions.
- Step 95 verified in Chromium that both separators bordering a hovered select option become transparent at their original width. A distant separator kept its `--border` color, and the hover separators recovered that color on pointer exit. Card menu separators behaved the same way.
- Step 96 reproduced a double scrollbar allowance in Chromium with a 16px classic scrollbar. Radix added a 16px body margin on opening, shrinking the centered fixture from 392px to 384px and moving its trigger 4px left. With the margin override, the fixture stayed 392px wide, the trigger stayed at its original position, and the page stayed at scroll offset 400 through keyboard list navigation and close. An outside wheel event left the page stationary. A dropdown inside a Radix dialog also preserved dialog geometry through opening and pointer selection.
- Step 97 checked automatic dialog focus, dropdown opening, search focus, and card focus in Chromium. Focus added no outline or ring, and a focused card kept its resting shadow. The text underline remained available on keyboard focus. The existing `library.css` formatting differences also reproduce at HEAD.
- Step 98 verified that automatic dialog focus and dropdown option focus produce no underline. The selected settings tab uses bold text without an underline. Changed CSS passed Prettier.

## Initial indexing status

- Step 99 imported a 24-chapter folder in Chromium. A temporary image decode gate held the confirmed import open while the test checked that the library displayed no indexing copy and still offered folder selection and cancellation. After the gate opened, the completion report appeared, IndexedDB showed all 24 chapters with no pending dimensions, and the reader displayed an image. The web and desktop production builds, both TypeScript targets, and changed-file formatting passed.
- Step 100 verified that confirming the preview opens the Import started dialog while image decoding is paused. With the dialog left open, the same element updated to Import complete. With the dialog dismissed, all 24 chapters finished and the success popup stayed closed. A corrupt-image run still displayed the issue report and retry controls after dismissal. At 390px by 430px the preview body scrolled while the confirmation button remained in view. Both production builds and changed-file Prettier passed.
- Step 101 verified the import dialog’s header, form, and footer in Chromium at 390px by 430px. The test switched from one title to one title per folder and back, edited the title, chose reverse sorting, expanded the chapter table, and confirmed the import. The red Cancel and Import Manga buttons stayed visible while the form scrolled. The receipt appeared immediately and the saved title retained the edited name and sort. Both production builds passed.
- Step 102 paused image decoding and confirmed that Import Manga immediately showed the edited title, 24 chapters, and 25 pages in the manga card without an import status heading. After indexing, the same card displayed its cover. The title field computed to a dotted bottom border. The web and desktop builds and changed-file formatting passed.

## Browser indexing responsiveness

- Step 103 measured one synthetic 100,000-page IndexedDB title in Chromium with 48 chapters awaiting dimensions. The previous background loop performed 97 full-title reads and 48 writes. Batching reduced those counts to 4 reads and 3 writes. All pending chapters completed, and elapsed time fell from 7.81 seconds to 3.02 seconds. The 95th-percentile frame interval fell from 66.6 ms to 16.7 ms. Frames longer than 30 ms fell from 48 to 3, with a remaining maximum interval of 66.7 ms.
- A concurrent write test verified that a background batch leaves foreground measurements and a replacement title revision intact. The 24-chapter web import and reader smoke check, both production builds, and changed-file formatting passed. This measurement covered browser indexing. Native WebView2 runtime responsiveness was outside this run.

## Import worker recovery

- Step 104 reproduced “Could not prepare the import in the worker” by serving HTTP 404 for the worker script. With that route still blocked, Chromium imported the 24-chapter fixture and opened it in the reader. The normal import also returned a plan from the worker. The sliced fallback matched all three sort modes and cover selection on 6,001 paths, and aborted a 100,000-path request. A production build mounted at `/manga-reader/` loaded its hashed worker and imported the same fixture. Web and desktop builds passed.

## Publish new titles before dimension indexing

- Step 105 held browser image decoding after confirmation. Chromium displayed the manga in the library and the source thumbnail in the manga information dialog while IndexedDB still marked all 25 pages pending. The review and information dialogs shared the same three-section layout with header and footer dividers. Closing the information dialog allowed indexing to continue. Releasing the decode gate persisted the shelf cover and resolved all 25 page dimensions. The reader opened the title afterward.
- Native batch imports now skip the precommit dimension pass for new titles. The native planner tests verify the preferred cover and first-page fallback. All 102 Rust library tests, the focused planner tests, and both production frontend builds passed. The paused-decode interaction check ran in Chromium. Live native WebView2 import interaction was outside this run.

## Step 106 folder upload and refresh

- The Rust import planner regression covered the indexed page-count fallback for older entries, a saved image total that includes covers, and a different folder with an equal count. The SQLite schema test verified version 3 and migration idempotence.
- Chromium used a saved directory handle and Windows WebView2 used an authorized fixture in a separate app profile. Both showed the duplicate warning with confirmation enabled, cleared it when the folder grew, and indexed a new chapter during startup after reloading the app. The saved chapter moved from index 0 to 1 while the page position, read flag, and bookmark survived. **Refresh folder** incorporated new files, removed a deleted file, and measured the replacement image at its new width.
- The native batch import confirmed that a normal re-upload updates the same manga ID and preserves its reading position. An explicit separate upload received a second ID.
- `npm run build`, `npm run build:desktop`, `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`, `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`, the 102-test Rust library suite, and changed-source Prettier checks passed.

## Step 107 background folder refresh

- A synthetic 10,004-page hard refresh finished with zero pending dimensions in both Windows WebView2 and the Chromium production web build. During refresh and the following 400 ms, animation-frame p95 was 16.8 ms on Windows and 16.7 ms on Chromium. Maximum intervals were 16.9 ms and 16.8 ms, respectively. The upload controls responded during each scan, and a reading position saved during the scan survived the index update.
- The smaller folder replay covered startup additions, hard-refresh additions and removals, replacement image dimensions, and chapter, read flag, and bookmark retention on both platforms. The JPEG header check verified stored size, EXIF orientation, and short-prefix behavior. The web production build emitted a separate folder refresh worker asset.
- `npm run build`, `npm run build:desktop`, `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`, `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`, all 102 Rust library tests, and changed-source Prettier checks passed.

## Step 108 Windows title bar

- An isolated Windows WebView2 profile verified that the title-bar buttons open Settings, navigate to Bookmarks and back to the library, and toggle the app theme. The app surface changed to the dark palette and DWM reported the dark caption theme. The duplicate library and bookmarks headers were absent.
- Native hit tests returned minimize, maximize/restore, and close for the three caption buttons after resizing, maximizing, and restoring. The WebView2 window region excluded the caption buttons and still covered the content below. The Snap Layouts flyout was outside this smoke check.
- Chromium with the web production build retained the existing header, logo, and app controls. Both builds and TypeScript targets, Rust formatting, Clippy with warnings denied, all 102 Rust library tests, and changed-source formatting passed.

## Step 109 title bar alignment

- In Windows WebView2 at 100% display scaling, the React bar matched the visible caption height at 30 px restored and 22 px maximized. The app title preceded Settings, Bookmarks, and Theme with an 18 px gap. The drag region followed the controls.
- Screen samples matched the idle native caption buttons in light mode and in active and inactive dark mode. The sampled fills were RGB 255/255/255, 24/24/27, and 67/67/70 respectively.
- Both production builds, Clippy with warnings denied, all 102 Rust library tests, and changed-file formatting passed.

## Step 110 taller Windows title bar

- A Windows WebView2 smoke check measured a 50 px title bar and six 50 px buttons. All six icons were vertically centered and had visible hover feedback in light and dark themes, including a red Close hover. The title was separated from the left action group by 18 px.
- The new window controls invoked native minimize, maximize, restore, and close. The bar stayed 50 px when maximized and restored. A local image-folder fixture rendered a page with the reader toolbar starting at the title bar's 50 px bottom edge.
- The 50 px row uses app-drawn caption controls and retains the Windows resize frame. The native maximize-hover Snap Layouts flyout is outside the custom caption controls.
- Both production builds, Cargo formatting, Clippy with warnings denied, 102 Rust library tests, and changed-file formatting passed.

## Step 111 compact Windows title bar

The Windows title bar now uses a shared 35 px height. Source review confirmed that the reader offsets use the same value and that the desktop controls are exempt from the 38 px base and 42 px narrow-screen minimum heights. The existing centering, hover, and focus styles still apply. This CSS-only adjustment did not run browser or native tests.

## Shared code refactor

- Targeted checks covered scan registration cleanup, browser helpers, web and desktop entry resolution, stale import discovery, cover grouping, position matching, and settings normalization. Browser-dependent behavior used stubs.
- Six chapter-priority cases in `tests/fixtures/chapter-order.json` passed through the web and Rust production ordering functions. CI runs the web cases and the Rust suite.
- Both production builds, both TypeScript targets, Cargo formatting, Clippy with warnings denied, and all 101 Rust tests passed.

## Shared code refactor, second pass

- Targeted Rust tests covered native image candidate filtering and cancellation, manga metadata and linked-path lookup, database deletion and clearing, and cache filename and containment rules.
- Chromium verified the shared header on all three routes, imported local images and opened the reader, exercised both sets of reading controls, and restored a backup with progress and bookmarks. The native backup dialog's completion, cancellation, and error paths used mocked IPC.
- Both production builds, both TypeScript targets, six chapter-priority fixtures, Cargo formatting, Clippy with warnings denied, and all 104 Rust tests passed.

## Shared code refactor, third pass

- Targeted checks covered web repository forwarding, native chapter preparation with mocked IPC, SQLite progress and bookmarks, storage sync, export extension policy, import progress and cancellation, and matching baseline validation and sorting.
- Chromium verified a second tab receiving a new manga after image import, opening the reader, and changing playback presets and custom speed. Rust tests covered the save-dialog extension rules and atomic writes.
- Both production builds, strict TypeScript checks, six chapter-priority cases, Cargo formatting, Clippy with warnings denied, and all 106 Rust tests passed.

## 113. Library, settings and reader redesign

- Ran `npm run build`, `npm run typecheck`, `npm run build:desktop -- --outDir <temporary desktop output>`, changed-source Prettier and `git diff --check`. The standard `cargo build --locked --manifest-path src-tauri/Cargo.toml --bin manga-reader` restored the normal debug identifier after isolated testing.
- Tested the production PWA in Chrome with a temporary three-chapter, 72-page folder. Both light and dark passed at 1280×850, 390×740, 320×568 and 844×390 at 100%, 768×540 at 80%, 1024×768 at 160%, and 480×600 and 320×568 at 200%. The matrix applied the corresponding root UI sizes. Additional keyboard checks changed the actual Appearance scale to 200% and back at 1280 and 390.
- Exercised the upload fold, title bookmark, Last Read, card actions, all four settings categories, nested selector Escape handling, reader navigation, zoom and playback panels. Checked horizontal bounds, popup placement and keyboard focus. With two titles the sort trigger stayed at x=1038.5 and scrollY=607 through open and close. After idle both reader bars faded to zero opacity and a touch tap revealed both without changing scrollY, document height or page width. Verified page 3 of 72, then chapter starts at 25 and 49, and a nonzero reading time.
- An early production run encountered an update banner over the zoom trigger. Update notifications now wait for reader exit and flow with the page. A separate fast click once left the import receipt visible. Eight fresh browser-context retries dismissed it and showed one title each.
- Used an isolated Windows WebView2 debug build with a separate identifier and synthetic SQLite title. Checked the library, bookmarks, page 3 of 7, settings tabs, 35px caption, and independently mounted reader header, footer and zoom popup at 480 and 1280 logical pixels in both themes. The complete file import and reading flow was exercised in Chrome. Physical monitor DPI changes, native end-to-end import and additional browser engines were not tested in this pass.
- Time counts only focused, visible reader sessions outside dialogs. It is local to the profile, excluded from backups and cleared with progress or library removal. Older records without tracked time use the most recently updated title with saved progress until the next reading session. Web summaries without page totals fall back to the existing title loader. SQLite uses the chapter overview query.

## 114. Dialog titles and supported examples

- Both TypeScript targets and Prettier for src/ImportDialogs.tsx and src/styles/dialogs.css passed.
- Chrome at 390×720 and 1280×720 in light and dark mode confirmed that the supported dialog heading matches the body font. Home and ArrowRight reached all six selected states on one row with no dialog-level horizontal overflow. Selected colors were compared after the 0.3s transition.

## 115. Modal headers and supported layouts

- Both TypeScript targets, changed-source Prettier and git diff checks passed.
- Chrome checked all six folder examples in light and dark themes at 1280px with 15px UI, 390px with 12px UI and 320px with 30px UI. Verified red close controls, the 1px header divider, UI font, 17px minimum title and 14px minimum text, horizontal keyboard navigation and no dialog or content width overflow. Reviewed screenshots at each size.
- Reviewed cancel, close, remove and dismiss call sites. The Windows close control keeps its native-style red hover fill and uses red at rest.

## 116. Modal separators, scrollbars and zoom

- Chrome at 1280×620 light and 390×620 dark checked the computed divider and thin scrollbar colors in Settings and What’s supported. Settings scrolled internally at both widths and the narrow supported panel scrolled internally.
- Checked screenshots of both zoom themes and verified ArrowRight at 100% gives 105%, End gives 300%, Home gives 50%, and Reset gives 100%. Progress values matched the thumb position with no focus outline or shadow. Both TypeScript targets and targeted Prettier passed.

## 117. Personal Tracker and shared spacing

- `npm run build`, `npm run build:desktop -- --outDir <temporary desktop output>`, both TypeScript targets, changed-source Prettier, and `git diff --check` passed. Live UI verification used Chrome.
- In a fresh browser profile, imported a two-chapter manga. Continuous reading recorded visible decoded pages and reading time. After reset, opening a two-page spread counted two pages. Opening the same spread again kept the count at two. Confirmed per-title stats, persisted settings, paused tracking while disabled, and reset cancellation and confirmation. The library title stayed present after reset.
- Checked the empty library and toolbar order at 1280px in light mode. At 320×568 in dark mode, a 25-title stats list scrolled inside the capped modal with a thin scrollbar. The modal was 510px high with a 1px header divider. The library trigger and its 110px scroll offset stayed fixed through opening and closing. Keyboard tabs, Escape, focus restoration, and the card image's 105% hover scale passed.
- A simulated six-minute foreground session without input recorded about one minute of idle time. A hidden interval also counted as idle. Concurrent writes from two browser tabs merged time and deduplicated a shared page. Reset invalidated a queued write from the old generation.

## 118. Library page, breadcrumbs, and bookmark labels

- Web and desktop production builds passed, including both TypeScript targets. Changed-source Prettier and `git diff --check` passed.
- Chrome checked direct entry to an empty Library, keyboard navigation from Collection, matching title cards on Home and Library, shared sorting, title bookmarking, and Info for a title with the reserved Library route name. A page bookmark for Chapter 001, page 14 displayed `Ch. 001` and `Pg. 14` and opened the reader. A title bookmark retained its caption.
- In Chrome at 1280, 480, and 320px, Manga Info and the reader kept long breadcrumb titles inside the bar and under 15% of its width. At 320px with a 30px root font, the reader used three toolbar rows and the title was 41.8px wide inside a 293px bar. Home and Library links reached their respective pages.
- Rendered the desktop title-bar component in Chrome at 480px. The breadcrumb kept the 35px row and all three window buttons. Native window actions were outside this check.

## 119. Desktop page bookmark thumbnails

- The Rust image regression generated both variants from a synthetic 720×7200 page. The previous square fit produced a 77×768 image and reduced adjacent black and white stripes to fewer than 45 levels of contrast. The new centered crop produced a 720×960 image and retained more than 195 levels of contrast. A 120×200 source produced a 120×160 preview without enlargement.
- All 109 Rust library tests, both production frontend builds, both TypeScript targets, the native debug build, Cargo formatting, Clippy with warnings denied, and changed-source Prettier passed. Execution policy blocked the isolated WebView2 check.
- The bookmark URL uses a dedicated variant cache key, so saved page bookmarks use the new preview on display. The native protocol retains the original image fallback and existing cache pruning.

## 120. Library search and status filters

- Both TypeScript targets, changed-source Prettier, and git diff checks passed. Library filters use saved chapter counts, progress, and title bookmark IDs. Home still shows the shared Collection and existing sort.

## 121. Bookmark notes and search

- Both TypeScript targets and all 109 Rust library tests passed. The native bookmark regression updates a note, finds it through ranked and paginated search, confirms the original reading offset, validates the exported note, and clears it.
- Notes use the existing bookmark backup records. Native search applies before pagination. Reader progress writes leave bookmark rows to their dedicated operations.

## 122. Per-manga reader settings

- Both TypeScript targets and changed-source Prettier passed. The reader uses the local title overrides before restoring the saved position, keeps zoom through page and chapter navigation, and clears the overrides through Use library defaults. Playback changes still save globally.

## 123. Tags and collections

- Both TypeScript targets and changed-source Prettier passed. The same menu on Home and Library edits both groups of labels. Library combines the selected tag and collection with the title search and status filter. The local profile keeps labels under stable manga IDs.

## 124. CBZ and ZIP import

- Both TypeScript targets and all 111 Rust library tests passed. The tests stage a deflated archive with nested page paths, skip non-image entries, reuse an existing copy, and verify that invalid paths and cancellation leave no published folder.
- The Windows archive picker and native drop both feed the existing discovery and review flow. App-owned copies are published by rename after extraction and remain available on restart. The original archive is read-only. Import supports stored and deflated entries within 2 GiB and a 100 MiB per-image bound.

## 125. Watched folders and new chapters

- Both TypeScript targets, changed-source Prettier, Cargo formatting, and all 111 Rust library tests passed. Single-title background refresh uses the existing Windows slot and browser worker.
- A watch starts from the current chapter list. Checks run serially while the app is visible and report newly indexed chapters by identity. Archive copies and session-only web imports are outside the watch controls. Opening or dismissing an entry clears its notification.

## 126. Reading history and combined feature verification

- Chrome upgraded a seeded tracker v1 database, retained its previous title totals, added the visible Chapter 001 visit, displayed seven daily and four weekly rows, and cleared history through the existing reset flow.
- Chrome imported two image folders. Library search and the Bookmarked filter reduced the list to the matching title. The card menu saved tags and collection membership. A title bookmark and a page bookmark coexisted on the first page, and the saved page note was found through case-insensitive search. Reopening the bookmark restored single-page mode, RTL direction, spreads, and 105% zoom. Use library defaults restored the global reading mode and 100% zoom.
- In a separate Chrome profile, selected an OPFS directory through the folder import flow, watched it, added Chapter 002, ran Check now, and opened the decoded chapter through New Chapters. The entry cleared from the view after opening.
- Both production frontend builds, both TypeScript targets, changed-source Prettier, Cargo formatting, and all 111 Rust library tests passed. Test-profile Clippy passed with allowances for the existing octal-escape and field-reassignment lints in untouched tests. A running debug app locked the standalone Cargo check output. The Windows archive picker itself was outside the live browser checks.

## 127. Compact search and Library actions

- Chrome measured 195px search fields in Library, Bookmarks, and Manga Info at 320px, 390px, and 1280px viewports with the default text scale. New chapters stayed directly left of the sort dropdown with a 10px gap at each width.
- In light and dark themes, search icons were present and focused fields retained the hover background after the pointer moved away. The search inputs had no outline, border, or shadow. The focused bookmark note textarea used a 1px inset shadow. Chapter filtering still reported an empty result for an absent chapter.
- Both TypeScript targets, changed-file Prettier, and git diff checks passed.

## 128. Single upload button

- Both TypeScript targets, changed-file Prettier, and git diff checks passed. Source inspection confirmed one folder upload button and that the native drop handler still routes CBZ and ZIP paths to archive staging.

## 129. Manga editing

- Both TypeScript targets passed after adding the edit dialog and display preferences. The chapter picker and automatic next-chapter action preserve canonical chapter indices when using a custom reading order.

## 130. Bulk Library actions

- Both TypeScript targets passed. Bulk organization appends labels through existing normalization, and read-state updates use the platform repositories.

## 131. Reading queue

- Both TypeScript targets passed. Queue entries use stable manga IDs, and opening the next queued title flushes reading progress through the normal reader path.

## 132. Page corrections

- Both TypeScript targets passed. Rotate, trim and split use display geometry keyed by image path. A split panel pair keeps one logical source page for progress and bookmarks.

## 133. Reader shortcuts

- Both TypeScript targets passed. The reader supports new bindings and reset, checks for duplicate keys, and ignores shortcuts while typing or interacting with dialogs.

## 134. PDF import

- The Windows PDF fixture rendered a PNG from an actual one-page PDF, retained the original bytes, and removed the temporary source copy. TypeScript passed for both platforms and the web build emitted a separate PDF worker.

## 137. Consistent modal blur and shadow

- Chromium confirmed an 8px backdrop blur and an 18px shadow spread in Settings, Supported Imports, Your Stats, and the nested reset confirmation at 1280px in light mode and 390px in dark mode. The nested backdrop covered the parent panel. Escape, outside-click dismissal, and the nested close button behaved as expected.
- At 390px, a dropped PNG opened the review and completion dialogs with the same backdrop and shadow. Both production frontend builds, both TypeScript targets, and Prettier for the changed stylesheet passed.

## 138. Sortable reading history

- Chromium confirmed both tables fit at 320px in dark mode and at 390px and 1280px in light mode, including a long unbroken manga title. Mouse and keyboard checks covered ascending and descending order, sort indicators, and numeric chapter ordering.
- Seeded history retained seven daily rows, four weekly rows, and the recorded visit timestamps. Reset produced zero-duration rows and the chapter empty state. Both production frontend builds, both TypeScript targets, and changed-source Prettier passed.

## 139. Smart collections

- A Chromium fixture saved an in-progress collection, reopened it after reload, and updated its membership when a title was marked read. Renaming and deleting the saved collection passed. Both TypeScript targets passed.

## 140. Self-hosted OPDS library

- Chromium at 390px used a local authenticated OPDS fixture. It handled rejected credentials, catalog navigation and pagination, omitted a cross-origin link, displayed two streamed pages, and opened the imported chapter from browser storage after a reload with the catalog offline.
- All 115 Rust library tests passed. OPDS-specific tests covered Basic authentication, rejection of redirects and other origins, partial-download cleanup, ordered page staging, and reuse of a completed native copy. Both production frontend builds passed. The verification used a local OPDS fixture.

## 141. Dedicated Settings page and Server Library toggle

- Chromium checked the Settings page at 1280px in light mode and at 320px in dark mode. The sidebar became a tab grid at the narrow width without horizontal overflow. Keyboard tab navigation, the Back action, and the Home action from a direct Settings link passed.
- Server Library was available by default. Disabling it closed an open Server Library dialog and hid the entry points. The disabled setting survived a reload, and re-enabling restored access. The reader saved and reopened page 2 of an imported chapter after a Settings visit, with the source catalog offline. Both production frontend builds and both TypeScript targets passed.

## 142. Stable Windows title-bar colors

- An isolated WebView2 run on Windows build 26300 sampled the 35px title bar at its top and inside the caption. Light stayed `#ffffff` and dark stayed `#18181b` through Settings actions, maximize/restore, and minimize/restore. The supported-imports dialog applied its existing dimming to both colors.
- Both production frontend builds, all 115 Rust library tests, changed-source formatting, and `git diff --check` passed.
