# Manga Reader 2.0.0

A local-first reader for Windows and the web. Import image folders, read in continuous scroll or single-page mode with optional two-page spreads and RTL navigation, and save bookmarks and reading progress. Windows uses Tauri, Rust, and SQLite. The web app uses IndexedDB and can run offline after an initial production load.

## Run and build

Install dependencies with `npm ci`. CI uses Node.js 22 and also runs the Rust checks on Windows.

| Target  | Development         | Production                                                                                      |
| ------- | ------------------- | ----------------------------------------------------------------------------------------------- |
| Web     | `npm run dev`       | `npm run build`, then serve `dist/` over HTTPS or localhost                                     |
| Windows | `npm run tauri:dev` | `npm run tauri:build` produces the NSIS installer under `src-tauri/target/release/bundle/nsis/` |

Windows builds require Rust and the Tauri build prerequisites. `npm run build:desktop` builds the desktop frontend into `dist/`. `npm run tauri:build:signed` builds the installer with signed updater artifacts when a signing key is configured.

## Code structure

Vite selects `src/main.web.tsx` or `src/main.desktop.tsx`. Both call `src/mountApp.tsx` to mount the shared React app. Web uses `BrowserRouter` and the production service worker. Windows uses `HashRouter` in Tauri. The build resolves the shared `data` imports and `@platform/useImport` to the selected platform adapter.

| Path                                                                                      | Responsibility                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/App.tsx`, `src/app-tsx/`, `src/settingspanel-tsx/`                                   | Routes, library, settings, the shared web header, and the Windows title bar                                                                                                            |
| `src/Reader.tsx`, `src/reader-tsx/`                                                       | Reader sessions, viewport geometry, page rendering, and reader controls                                                                                                                |
| `src/importTypes.ts`, `src/useImportDiscovery.ts`, `src/sync.ts`                          | Shared import contracts and preview state, plus same-window and cross-tab storage notifications                                                                                        |
| `src/web/`                                                                                | Browser folder access, IndexedDB storage, validation, and workers for import planning and folder refresh. `mangaRecords.ts` prepares the records used by saves, migration, and restore |
| `src/desktop/`, `src/tauri-bridge/`                                                       | Frontend adapters for native discovery, indexing, and storage. The bridge defines IPC types, decodes responses, and shares native chapter preparation                                  |
| `src-tauri/src/lib.rs`                                                                    | Tauri setup, command registration, native window events, and the image protocol                                                                                                        |
| `components/fs/`, `components/import_scan/`, `components/import/`, `components/indexing/` | Authorized folder scans, shared image candidate collection, import planning, and background indexing                                                                                   |
| `components/db-rs/`, `components/storage/`, `components/repo/`, `components/validation/`  | SQLite schema, queries and backups, scoped reader sessions, repository operations, caching, and validation                                                                             |
| `src-tauri/src/components/protocol/`, `src-tauri/src/commands/`                           | Native image URLs, disk cache files, save dialogs, window controls, and diagnostics                                                                                                    |
| `src/style.css`, `src/styles/`                                                            | CSS layers for themes, controls, feature layouts, and responsive styles                                                                                                                |

Paths beginning with `components/` are relative to `src-tauri/src/`. Within `components/db-rs/`, `reading_rows.rs` shares the SQLite statements used by progress saves, bookmark operations, and bulk writes. Frontend helpers such as `src/readingPosition.ts` and `src/playbackSettings.ts` share page matching and autoplay rules across their callers.

## Verification

```sh
npm run typecheck
node tests/chapter-order.test.mjs
npm run format:check
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

The web and Rust chapter-order tests use the same fixtures. CI also builds both frontend targets. See [the migration plan](migrate-to-rust.txt), [verification notes](docs/verification.md), and [CI workflow](.github/workflows/ci.yml).

## How it works

In the diagrams, frontend paths start at `src/`. Rust paths starting with `components/` or `commands/` are relative to `src-tauri/src/`.

### Import a manga folder

```mermaid
flowchart TD
    A["Choose or drop a folder<br/>App.tsx · pick / drop<br/>useImportDiscovery.ts · preview state"] --> B{"Platform"}
    B -->|Windows| C["Scan the authorized root<br/>components/import_scan/discovery.rs · discover_desktop_source_core<br/>components/fs/scanner.rs · collect_image_candidates"]
    B -->|Web| D["Walk the directory handle or group selected files<br/>web/importScan.ts · fromHandle / fromFiles"]
    C --> E["Plan titles and chapter counts<br/>components/import/planner.rs · build_import_plans"]
    D --> F["Review title, grouping, sort, and save target<br/>ImportDialogs.tsx · ImportDialog"]
    E --> F
    F -->|Cancel| G["Discard preview"]
    F -->|Confirm| H["App.tsx · confirmImport"]
    H --> I["Windows · batch index and commit to SQLite<br/>components/import/runner.rs · run_desktop_import_core<br/>components/indexing/title_indexer.rs · index_title_core"]
    H --> J["Web · plan in a worker, then commit to IndexedDB<br/>web/indexing/planWorker.ts / plan.ts<br/>web/importScan.ts · indexSource<br/>web/storage.ts · saveMangaIdb"]
    I --> K["Publish title and finish pending page dimensions in background<br/>components/indexing/background.rs / web/importScan.ts · scheduleBackground"]
    J --> K
```

A folder can contain loose images, chapter subfolders, or nested volumes. The import preview can split a collection into titles. Extract archives or convert PDFs to image folders first.

### Add chapters to an existing manga

```mermaid
flowchart TD
    A["Add images or chapter folders on disk"] --> B{"How is the change picked up?"}
    B -->|Re-upload| C["Compare exact folder identity, then image count<br/>components/import/planner.rs · build_import_plans<br/>ImportDialogs.tsx · ImportDialog"]
    C -->|More images| D["Default to updating the saved title"]
    C -->|Count has not increased| E["Show Manga Still Exist<br/>User can continue or cancel"]
    E -->|Continue| D
    D --> F["Run confirmed import against the saved title ID"]
    B -->|App startup| G["Check accessible folders for new page paths<br/>components/indexing/commands.rs · resume_background<br/>web/folderRefresh.ts · resumeBackground"]
    B -->|Card menu| H["Force a fresh scan and remeasure pages<br/>app-tsx/CardMenu.tsx · Refresh folder<br/>App.tsx · reindexFolder"]
    G -->|New pages found| I["Refresh off the UI thread<br/>components/indexing/title_indexer.rs · refresh_title_in_background<br/>web/folderRefreshWorker.ts"]
    H --> I
    I --> K["Match saved chapters and page positions<br/>components/indexing/matching.rs<br/>web/importScan.ts · chapterMatch<br/>readingPosition.ts · shared page lookup"]
    F --> K
    K --> J["Commit refreshed index and notify library"]
```

A background refresh keeps the old index available until the replacement is ready. Manual refresh can remove deleted pages from the index. The web app needs a saved directory handle and permission to check the folder after reload.

### Recover a moved folder or lost permission

```mermaid
flowchart TD
    A["Open a title whose folder is unavailable"] --> B["Check saved path or handle<br/>desktop/storageClient.ts · access<br/>components/storage/commands.rs · storage_check_access<br/>web/storage.ts · access"]
    B --> C["Re-link / re-index<br/>App.tsx · relink"]
    C -->|Existing location accessible again| D["Reuse existing source and progress"]
    C -->|Folder moved or access still unavailable| E["Pick replacement folder for the same title<br/>App.tsx · pick"]
    E --> F["Preview replacement against saved title<br/>ImportDialogs.tsx · title and content mismatch checks"]
    F -->|Confirm| I["Match chapters and remap positions and bookmarks<br/>components/indexing/matching.rs<br/>readingPosition.ts · shared page lookup"]
    F -->|Cancel| H["Keep saved source"]
    I --> G["Save replacement path or handle under the existing title ID<br/>components/indexing/title_indexer.rs · index_title_core<br/>web/importScan.ts · indexSource"]
```

On Windows, selecting the replacement folder authorizes that root. In the browser, a saved handle may be reusable after permission is granted again.

### Export a backup

```mermaid
flowchart TD
    A["Settings → Storage → Export<br/>settingspanel-tsx/SettingsPanel.tsx · exportData"] --> B{"Platform"}
    B -->|Windows| C["Native save dialog<br/>commands/cache.rs · export_backup_to_file / pick_export_destination"]
    C --> D["Serialize one title at a time from a SQLite read transaction<br/>components/db-rs/backup.rs · write_backup_json"]
    D --> E["Publish the completed file atomically"]
    B -->|Web| F["Serialize one title at a time into JSON Blob parts<br/>web/storage.ts · exportBackupIdbBlob"]
    F --> G["Download manga-reader-backup.json<br/>downloadBlob.ts · downloadBlob"]
```

The JSON contains library metadata, progress, bookmarks, and settings. Windows metadata can contain local paths. Keep the manga image folders separately. Browser handles and filesystem grants are outside the backup.

### Restore a backup

```mermaid
flowchart TD
    A["Settings → Storage → Import<br/>settingspanel-tsx/SettingsPanel.tsx"] --> B{"Platform"}
    B -->|Windows| C["Native file picker and bounded validation<br/>commands/cache.rs · import_backup_from_file / read_and_validate_backup_file"]
    B -->|Web| D["Read JSON and validate before writing<br/>settingspanel-tsx/SettingsPanel.tsx · importData<br/>web/validation.ts · validateBackup"]
    C --> E["Upsert titles and settings in one SQLite transaction<br/>components/db-rs/backup.rs · restore_backup_tx"]
    D --> F["Upsert library records, progress, and settings in one IndexedDB transaction<br/>web/storage.ts · restoreBackupIdb"]
    E --> G["Apply settings and reload the library<br/>settingspanel-tsx/SettingsPanel.tsx · applyImportedBackup"]
    F --> G
    G --> H["Re-link folders that are unavailable"]
```

Restore updates matching title IDs and keeps other library entries. A validation failure leaves the existing library intact.

### Read pages and save progress

```mermaid
flowchart TD
    A["Open title, chapter, or bookmark<br/>Reader.tsx / reader-tsx/DesktopReader.tsx"] --> B{"Platform"}
    B -->|Windows| C["Load active chapter pages and chapter manifest<br/>components/db-rs/reader_session.rs · prepare_reader_session"]
    B -->|Web| D["Load title metadata and saved positions<br/>web/storage.ts · getMangaIdb"]
    C --> E["Render the current page range<br/>reader-tsx/geometry.ts · getWindowRange"]
    D --> E
    E --> F["Track page and offset<br/>useProgressSave.ts · useProgressSave"]
    F --> G["Save progress with a revision check<br/>components/db-rs/queries.rs · save_progress<br/>web/storage.ts · saveProgressIdb"]
    G --> H["Notify other views and tabs<br/>sync.ts · broadcastSync / subscribeStorageSync"]
```

### Manage memory during reading and indexing

```mermaid
flowchart TD
    A["Chapter opens or viewport moves"] --> B["Compute the visible page window<br/>reader-tsx/geometry.ts · getWindowRange"]
    B --> C["Observe nearby pages<br/>PageImage.tsx · observe"]
    C --> D{"Image source"}
    D -->|Windows native URL| E["Serve authorized image data<br/>components/protocol/handler.rs · handle_mangaimg_request"]
    E --> F["Prune disk variants at 500 MiB or 1,000 files<br/>commands/cache.rs · prune_cache"]
    D -->|Web or Blob fallback| G["Bound and prioritize image work<br/>imageQueue.ts · ImageQueue"]
    G --> H["Retain displayed URLs and revoke unused URLs<br/>objectUrlPool.ts · ObjectUrlPool"]
    I["Import or refresh"] --> J["Bound discovery and retained snapshots<br/>components/fs/discovery.rs · discover_library_core<br/>web/importScan.ts · fromHandle"]
    J --> K["Limit indexing jobs and prioritize reader chapters<br/>components/indexing/background.rs<br/>web/importScan.ts · scheduleBackground"]
    K --> L["Run refresh scans off the UI thread<br/>components/indexing/title_indexer.rs · refresh_title_in_background<br/>web/folderRefreshWorker.ts"]
```

Windows caps native image reads at 100 MiB per file. Background dimension writes are revision-checked so an older job cannot overwrite the current index.
