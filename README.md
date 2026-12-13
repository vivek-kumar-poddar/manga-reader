# Manga Reader 2.0.0

A local-first reader for Windows and the web. Import image folders, browse your Library, read in continuous scroll or single-page mode with optional two-page spreads and RTL navigation, and save bookmarks and reading progress. Your Stats tracks pages and reading time locally. Windows uses Tauri, Rust, and SQLite. The web app uses IndexedDB and can run offline after an initial production load.

See the [app reference](docs/app-reference.md) for current routes, UI conventions, features, and storage ownership.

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

Frontend paths start at `src/`. Rust paths starting with `components/` or `commands/` are relative to `src-tauri/src/`.

Each box shows a **bold step name**, followed by one *file → function* per line.

**Color legend**

| Color  | Meaning                                  |
| ------ | ---------------------------------------- |
| 🔵 Blue   | Entry point / user action                |
| 🟣 Purple | Shared UI or logic (both platforms)      |
| 🟠 Orange | Windows only (Tauri / Rust / SQLite)     |
| 🟢 Green  | Web only (browser / IndexedDB / workers) |
| 🟡 Yellow | Decision point                           |
| 🔷 Teal   | Result: data saved, published, or synced |
| 🔴 Red    | Cancel / discard / keep existing state   |

### Import a manga folder

```mermaid
%%{init: {"flowchart": {"curve": "basis", "nodeSpacing": 40, "rankSpacing": 55}}}%%
flowchart TD
    A["<b>Choose or drop a folder</b><br/><i>App.tsx</i> → pick / drop<br/><i>useImportDiscovery.ts</i> → preview state"]:::entry
    B{"Platform?"}:::decision

    C["<b>Scan the authorized root</b><br/><i>components/import_scan/discovery.rs</i><br/>→ discover_desktop_source_core<br/><i>components/fs/scanner.rs</i><br/>→ collect_image_candidates"]:::win
    D["<b>Walk handle or group files</b><br/><i>web/importScan.ts</i><br/>→ fromHandle / fromFiles"]:::web

    E["<b>Plan titles and chapter counts</b><br/><i>components/import/planner.rs</i><br/>→ build_import_plans"]:::win
    F["<b>Review title, grouping, sort, save target</b><br/><i>ImportDialogs.tsx</i> → ImportDialog"]:::shared

    G["<b>Discard preview</b>"]:::stop
    H["<b>Confirm import</b><br/><i>App.tsx</i> → confirmImport"]:::shared

    I["<b>Batch index and commit to SQLite</b><br/><i>components/import/runner.rs</i><br/>→ run_desktop_import_core<br/><i>components/indexing/title_indexer.rs</i><br/>→ index_title_core"]:::win
    J["<b>Plan in worker, commit to IndexedDB</b><br/><i>web/indexing/planWorker.ts</i> / <i>plan.ts</i><br/><i>web/importScan.ts</i> → indexSource<br/><i>web/storage.ts</i> → saveMangaIdb"]:::web

    K["<b>Publish title, finish page dimensions in background</b><br/><i>components/indexing/background.rs</i><br/><i>web/importScan.ts</i> → scheduleBackground"]:::result

    A --> B
    B -->|Windows| C
    B -->|Web| D
    C --> E
    D --> F
    E --> F
    F -->|Cancel| G
    F -->|Confirm| H
    H -->|Windows| I
    H -->|Web| J
    I --> K
    J --> K

    classDef entry fill:#DBEAFE,stroke:#1D4ED8,stroke-width:2px,color:#0B2A66
    classDef decision fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#4A2E00
    classDef win fill:#FFEDD5,stroke:#EA580C,stroke-width:2px,color:#4A1D00
    classDef web fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#052E16
    classDef shared fill:#EDE9FE,stroke:#7C3AED,stroke-width:2px,color:#2E1065
    classDef result fill:#CCFBF1,stroke:#0D9488,stroke-width:2px,color:#042F2E
    classDef stop fill:#FEE2E2,stroke:#DC2626,stroke-width:2px,color:#450A0A
```

A folder can contain loose images, chapter subfolders, or nested volumes. The import preview can split a collection into titles. Extract archives or convert PDFs to image folders first.

### Add chapters to an existing manga

```mermaid
%%{init: {"flowchart": {"curve": "basis", "nodeSpacing": 40, "rankSpacing": 55}}}%%
flowchart TD
    A["<b>Add images or chapter folders on disk</b>"]:::entry
    B{"How is the change<br/>picked up?"}:::decision

    C["<b>Compare folder identity, then image count</b><br/><i>components/import/planner.rs</i><br/>→ build_import_plans<br/><i>ImportDialogs.tsx</i> → ImportDialog"]:::shared
    D["<b>Default to updating the saved title</b>"]:::shared
    E["<b>Show “Manga Still Exist”</b><br/>User can continue or cancel"]:::decision
    F["<b>Run confirmed import</b><br/>against the saved title ID"]:::shared

    G["<b>Check folders for new page paths</b><br/><i>components/indexing/commands.rs</i><br/>→ resume_background<br/><i>web/folderRefresh.ts</i><br/>→ resumeBackground"]:::shared
    H["<b>Force fresh scan, remeasure pages</b><br/><i>app-tsx/CardMenu.tsx</i> → Refresh folder<br/><i>App.tsx</i> → reindexFolder"]:::entry

    I["<b>Refresh off the UI thread</b><br/><i>components/indexing/title_indexer.rs</i><br/>→ refresh_title_in_background<br/><i>web/folderRefreshWorker.ts</i>"]:::win
    K["<b>Match saved chapters and page positions</b><br/><i>components/indexing/matching.rs</i><br/><i>web/importScan.ts</i> → chapterMatch<br/><i>readingPosition.ts</i> → shared page lookup"]:::shared
    J["<b>Commit refreshed index, notify library</b>"]:::result

    A --> B
    B -->|Re-upload| C
    B -->|App startup| G
    B -->|Card menu| H
    C -->|More images| D
    C -->|Count not increased| E
    E -->|Continue| D
    D --> F
    G -->|New pages found| I
    H --> I
    I --> K
    F --> K
    K --> J

    classDef entry fill:#DBEAFE,stroke:#1D4ED8,stroke-width:2px,color:#0B2A66
    classDef decision fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#4A2E00
    classDef win fill:#FFEDD5,stroke:#EA580C,stroke-width:2px,color:#4A1D00
    classDef shared fill:#EDE9FE,stroke:#7C3AED,stroke-width:2px,color:#2E1065
    classDef result fill:#CCFBF1,stroke:#0D9488,stroke-width:2px,color:#042F2E
```

A background refresh keeps the old index available until the replacement is ready. Manual refresh can remove deleted pages from the index. The web app needs a saved directory handle and permission to check the folder after reload.

### Recover a moved folder or lost permission

```mermaid
%%{init: {"flowchart": {"curve": "basis", "nodeSpacing": 40, "rankSpacing": 55}}}%%
flowchart TD
    A["<b>Open a title whose folder is unavailable</b>"]:::entry
    B["<b>Check saved path or handle</b><br/><i>desktop/storageClient.ts</i> → access<br/><i>components/storage/commands.rs</i><br/>→ storage_check_access<br/><i>web/storage.ts</i> → access"]:::shared
    C{"<b>Re-link / re-index</b><br/><i>App.tsx</i> → relink"}:::decision

    D["<b>Reuse existing source and progress</b>"]:::result
    E["<b>Pick replacement folder for the same title</b><br/><i>App.tsx</i> → pick"]:::shared
    F["<b>Preview replacement against saved title</b><br/><i>ImportDialogs.tsx</i><br/>→ title and content mismatch checks"]:::shared

    H["<b>Keep saved source</b>"]:::stop
    I["<b>Match chapters, remap positions and bookmarks</b><br/><i>components/indexing/matching.rs</i><br/><i>readingPosition.ts</i> → shared page lookup"]:::shared
    G["<b>Save replacement path or handle under existing title ID</b><br/><i>components/indexing/title_indexer.rs</i><br/>→ index_title_core<br/><i>web/importScan.ts</i> → indexSource"]:::result

    A --> B
    B --> C
    C -->|Existing location accessible again| D
    C -->|Moved, or access still unavailable| E
    E --> F
    F -->|Confirm| I
    F -->|Cancel| H
    I --> G

    classDef entry fill:#DBEAFE,stroke:#1D4ED8,stroke-width:2px,color:#0B2A66
    classDef decision fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#4A2E00
    classDef shared fill:#EDE9FE,stroke:#7C3AED,stroke-width:2px,color:#2E1065
    classDef result fill:#CCFBF1,stroke:#0D9488,stroke-width:2px,color:#042F2E
    classDef stop fill:#FEE2E2,stroke:#DC2626,stroke-width:2px,color:#450A0A
```

On Windows, selecting the replacement folder authorizes that root. In the browser, a saved handle may be reusable after permission is granted again.

### Export a backup

```mermaid
%%{init: {"flowchart": {"curve": "basis", "nodeSpacing": 40, "rankSpacing": 55}}}%%
flowchart TD
    A["<b>Settings → Storage → Export</b><br/><i>settingspanel-tsx/SettingsPanel.tsx</i><br/>→ exportData"]:::entry
    B{"Platform?"}:::decision

    C["<b>Native save dialog</b><br/><i>commands/cache.rs</i><br/>→ export_backup_to_file<br/>→ pick_export_destination"]:::win
    D["<b>Serialize one title at a time</b><br/>from a SQLite read transaction<br/><i>components/db-rs/backup.rs</i><br/>→ write_backup_json"]:::win
    E["<b>Publish completed file atomically</b>"]:::result

    F["<b>Serialize one title at a time</b><br/>into JSON Blob parts<br/><i>web/storage.ts</i><br/>→ exportBackupIdbBlob"]:::web
    G["<b>Download manga-reader-backup.json</b><br/><i>downloadBlob.ts</i> → downloadBlob"]:::result

    A --> B
    B -->|Windows| C --> D --> E
    B -->|Web| F --> G

    classDef entry fill:#DBEAFE,stroke:#1D4ED8,stroke-width:2px,color:#0B2A66
    classDef decision fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#4A2E00
    classDef win fill:#FFEDD5,stroke:#EA580C,stroke-width:2px,color:#4A1D00
    classDef web fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#052E16
    classDef result fill:#CCFBF1,stroke:#0D9488,stroke-width:2px,color:#042F2E
```

The JSON contains library metadata, progress, bookmarks, and settings. Windows metadata can contain local paths. Keep the manga image folders separately. Browser handles and filesystem grants are outside the backup.

### Restore a backup

```mermaid
%%{init: {"flowchart": {"curve": "basis", "nodeSpacing": 40, "rankSpacing": 55}}}%%
flowchart TD
    A["<b>Settings → Storage → Import</b><br/><i>settingspanel-tsx/SettingsPanel.tsx</i>"]:::entry
    B{"Platform?"}:::decision

    C["<b>Native file picker, bounded validation</b><br/><i>commands/cache.rs</i><br/>→ import_backup_from_file<br/>→ read_and_validate_backup_file"]:::win
    D["<b>Read JSON, validate before writing</b><br/><i>settingspanel-tsx/SettingsPanel.tsx</i><br/>→ importData<br/><i>web/validation.ts</i> → validateBackup"]:::web

    E["<b>Upsert titles and settings</b><br/>in one SQLite transaction<br/><i>components/db-rs/backup.rs</i><br/>→ restore_backup_tx"]:::win
    F["<b>Upsert records, progress, settings</b><br/>in one IndexedDB transaction<br/><i>web/storage.ts</i><br/>→ restoreBackupIdb"]:::web

    G["<b>Apply settings, reload the library</b><br/><i>settingspanel-tsx/SettingsPanel.tsx</i><br/>→ applyImportedBackup"]:::shared
    H["<b>Re-link folders that are unavailable</b>"]:::result

    A --> B
    B -->|Windows| C --> E
    B -->|Web| D --> F
    E --> G
    F --> G
    G --> H

    classDef entry fill:#DBEAFE,stroke:#1D4ED8,stroke-width:2px,color:#0B2A66
    classDef decision fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#4A2E00
    classDef win fill:#FFEDD5,stroke:#EA580C,stroke-width:2px,color:#4A1D00
    classDef web fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#052E16
    classDef shared fill:#EDE9FE,stroke:#7C3AED,stroke-width:2px,color:#2E1065
    classDef result fill:#CCFBF1,stroke:#0D9488,stroke-width:2px,color:#042F2E
```

Restore updates matching title IDs and keeps other library entries. A validation failure leaves the existing library intact.

### Read pages and save progress

```mermaid
%%{init: {"flowchart": {"curve": "basis", "nodeSpacing": 40, "rankSpacing": 55}}}%%
flowchart TD
    A["<b>Open title, chapter, or bookmark</b><br/><i>Reader.tsx</i><br/><i>reader-tsx/DesktopReader.tsx</i>"]:::entry
    B{"Platform?"}:::decision

    C["<b>Load active chapter pages + manifest</b><br/><i>components/db-rs/reader_session.rs</i><br/>→ prepare_reader_session"]:::win
    D["<b>Load title metadata, saved positions</b><br/><i>web/storage.ts</i> → getMangaIdb"]:::web

    E["<b>Render current page range</b><br/><i>reader-tsx/geometry.ts</i><br/>→ getWindowRange"]:::shared
    F["<b>Track page and offset</b><br/><i>useProgressSave.ts</i><br/>→ useProgressSave"]:::shared

    G["<b>Save progress with revision check</b><br/><i>components/db-rs/queries.rs</i> → save_progress<br/><i>web/storage.ts</i> → saveProgressIdb"]:::result
    H["<b>Notify other views and tabs</b><br/><i>sync.ts</i><br/>→ broadcastSync / subscribeStorageSync"]:::result

    A --> B
    B -->|Windows| C --> E
    B -->|Web| D --> E
    E --> F --> G --> H

    classDef entry fill:#DBEAFE,stroke:#1D4ED8,stroke-width:2px,color:#0B2A66
    classDef decision fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#4A2E00
    classDef win fill:#FFEDD5,stroke:#EA580C,stroke-width:2px,color:#4A1D00
    classDef web fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#052E16
    classDef shared fill:#EDE9FE,stroke:#7C3AED,stroke-width:2px,color:#2E1065
    classDef result fill:#CCFBF1,stroke:#0D9488,stroke-width:2px,color:#042F2E
```

### Manage memory during reading and indexing

```mermaid
%%{init: {"flowchart": {"curve": "basis", "nodeSpacing": 40, "rankSpacing": 55}}}%%
flowchart TD
    subgraph READ ["📖 Reading"]
        direction TD
        A["<b>Chapter opens or viewport moves</b>"]:::entry
        B["<b>Compute visible page window</b><br/><i>reader-tsx/geometry.ts</i><br/>→ getWindowRange"]:::shared
        C["<b>Observe nearby pages</b><br/><i>PageImage.tsx</i> → observe"]:::shared
        D{"Image source?"}:::decision

        E["<b>Serve authorized image data</b><br/><i>components/protocol/handler.rs</i><br/>→ handle_mangaimg_request"]:::win
        F["<b>Prune disk variants</b><br/>at 500 MiB or 1,000 files<br/><i>commands/cache.rs</i> → prune_cache"]:::win

        G["<b>Bound and prioritize image work</b><br/><i>imageQueue.ts</i> → ImageQueue"]:::web
        H["<b>Retain displayed URLs, revoke unused</b><br/><i>objectUrlPool.ts</i> → ObjectUrlPool"]:::web

        A --> B --> C --> D
        D -->|Windows native URL| E --> F
        D -->|Web or Blob fallback| G --> H
    end

    subgraph INDEX ["🗂️ Import / refresh"]
        direction TD
        I["<b>Import or refresh</b>"]:::entry
        J["<b>Bound discovery and retained snapshots</b><br/><i>components/fs/discovery.rs</i><br/>→ discover_library_core<br/><i>web/importScan.ts</i> → fromHandle"]:::shared
        K["<b>Limit indexing jobs, prioritize reader chapters</b><br/><i>components/indexing/background.rs</i><br/><i>web/importScan.ts</i> → scheduleBackground"]:::shared
        L["<b>Run refresh scans off the UI thread</b><br/><i>components/indexing/title_indexer.rs</i><br/>→ refresh_title_in_background<br/><i>web/folderRefreshWorker.ts</i>"]:::result

        I --> J --> K --> L
    end

    classDef entry fill:#DBEAFE,stroke:#1D4ED8,stroke-width:2px,color:#0B2A66
    classDef decision fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#4A2E00
    classDef win fill:#FFEDD5,stroke:#EA580C,stroke-width:2px,color:#4A1D00
    classDef web fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#052E16
    classDef shared fill:#EDE9FE,stroke:#7C3AED,stroke-width:2px,color:#2E1065
    classDef result fill:#CCFBF1,stroke:#0D9488,stroke-width:2px,color:#042F2E

    style READ fill:#F8FAFC,stroke:#94A3B8,stroke-dasharray:5 5,color:#334155
    style INDEX fill:#F8FAFC,stroke:#94A3B8,stroke-dasharray:5 5,color:#334155
```

Windows caps native image reads at 100 MiB per file. Background dimension writes are revision-checked so an older job cannot overwrite the current index.
