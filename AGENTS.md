# Manga Reader

Local-first manga library and reader for Windows and the web. Users import images into a library, read in scroll, single-page, or spread modes, and save progress and bookmarks. OPDS adds optional server browsing and downloads.

## Required UI/UX guide

All AI agents and models must read and follow the [UI/UX guidelines](docs/ui-ux-guidelines.md) before adding, editing, or removing any feature, UI element, or user-facing behavior.

## Platform split

Shared React/TypeScript UI starts at `src/mountApp.tsx` and `src/App.tsx`. Vite selects `src/main.web.tsx` (`BrowserRouter`, IndexedDB, production service worker) or `src/main.desktop.tsx` (`HashRouter`, Tauri/WebView2, Rust, SQLite). `vite.config.ts` resolves `./data` and `@platform/useImport` to the platform adapters. Keep shared models and adapter contracts aligned.

## Find the code

- **Library, routes, and settings** — `src/App.tsx`, `src/paths.ts`, `src/app-tsx/Library.tsx`, `src/MangaDetails.tsx`, `src/Bookmarks.tsx`, `src/settingspanel-tsx/SettingsPage.tsx`. Main routes are `/`, `/library`, `/bookmarks`, `/:slug/`, `/:slug/chN`, and `/app/settings`. Preserve `/read/:mangaId` and the `/manga/library/info` fallback for a title with slug `library`.
- **Import, re-link, and refresh** — `src/useImportDiscovery.ts` and `src/ImportDialogs.tsx` handle preview and confirmation. `src/web/importScan.ts` and `src/web/indexing/` handle browser scanning and planning. On Windows, start in `src/desktop/importScanClient.ts` and `src-tauri/src/components/{fs,import_scan,import,indexing}/`.
- **Reader and progress** — `src/Reader.tsx`, `src/reader-tsx/{DesktopReader,ReaderView}.tsx`, `src/PageImage.tsx`, `src/useProgressSave.ts`, and `src/sync.ts`. Geometry and input stay in the frontend. Windows loads the active chapter and serves images through `src-tauri/src/components/protocol/`.
- **Storage and backups** — `src/model.ts` defines the common records. Web uses `src/web/{storage,mangaRecords,validation}.ts`. Windows uses `src/desktop/storageClient.ts`, `src/tauri-bridge/`, and `src-tauri/src/components/{db-rs,storage,repo,validation}/`. IPC changes involve the typed bridge, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, and `src-tauri/capabilities/default.json`.
- **Local preferences and stats** — `src/profilePreferences.ts` supports per-title layouts, edits, corrections, queue, and saved filters. `src/personalTracker.ts` and `src/trackerStorage.ts` own local stats in a separate IndexedDB database. `src/readingTime.ts` supplies Last Read.
- **Server library** — `src/opds/` handles same-origin OPDS browsing, page streaming, and the local toggle. `src-tauri/src/commands/opds.rs` handles native requests and staging. `src/offlineCopies.ts` owns saved browser page files.
- **UI** — `src/style.css` orders the styles in `src/styles/`. Windows window chrome lives in `src/app-tsx/DesktopTitleBar.tsx` and `src-tauri/src/desktop_titlebar.rs`.

## Preserve

- Keep title IDs, slugs, chapter indices, saved positions, and bookmarks stable during re-link, refresh, and migration. Metadata backups omit image files and permission grants. Validate before writing and restore atomically.
- Keep explicit Windows root authorization, bounded file and image work, single-instance locking, and managed-copy cleanup. Publish imports through the existing review flow and keep background writes revision-checked. See [operational limits](docs/limits.md) when changing resource or storage behavior.

## Check the change

Run the checks that cover the changed path. Use `npm run typecheck` for shared TypeScript, `npm run build` and `npm run build:desktop` for both bundles, and `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib` for Rust. CI commands live in [ci.yml](.github/workflows/ci.yml). For trivial conditional or loop edits, edit directly and skip tests.

Use the relevant files above before reading background material. [README](README.md) covers setup, [verification](docs/verification.md) retains selected evidence, and the [migration roadmap](migrate-to-rust.txt) lists unfinished follow-ups. Record what actually ran and keep partial work visible.
