# Manga Reader

A local-first manga reader for Windows and the web. Import a library, resume where you left off, and organize titles with tags, smart collections, and a reading queue. Read in continuous scroll, single pages, or spreads with RTL support. Bookmarks, notes, and reading stats are stored locally.

- **Import:** Choose or drop image folders, or drop a PDF. Windows also accepts CBZ and ZIP archives. Review chapter grouping and sort order before confirming.
- **Watch folders:** Linked folders can be checked for new chapters. Open **Library → New chapters** for updates.
- **Server Library:** Connect to an OPDS 1 catalog directly on Home or in **Settings → Server**. Library also opens the catalog in a dialog. Stream compatible chapters or download them for offline reading. Use the [Komga OPDS v1 URL](https://komga.org/docs/guides/opds/) or the [Kavita OPDS URL](https://wiki.kavitareader.com/guides/features/opds/). The web app requires the server to allow its origin. Turning off Server Library disconnects the current session and hides the controls.
- **Backup:** **Settings → App → Backup & restore** exports library metadata, progress, bookmarks, and settings. Keep your image files separately. Re-link folders when prompted after restore.

## Run locally

Install dependencies with `npm ci`. CI uses Node.js 22. Windows builds also need Rust and the Tauri build prerequisites.

| Target  | Development         | Production                                                                                   |
| ------- | ------------------- | -------------------------------------------------------------------------------------------- |
| Web     | `npm run dev`       | `npm run build`, then serve `dist/` over HTTPS or localhost                                  |
| Windows | `npm run tauri:dev` | `npm run tauri:build` writes an NSIS installer under `src-tauri/target/release/bundle/nsis/` |

`npm run build:desktop` builds only the Windows frontend. Both frontend builds use `dist/`. Use `npm run tauri:build:signed` with a configured signing key to produce signed updater artifacts.

## Contributing

Read [AGENTS.md](AGENTS.md) for the code map, platform boundaries, and targeted checks.
