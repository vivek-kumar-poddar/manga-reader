# Manga Reader app reference

## Routes and navigation

| Route           | Contents                                                                                                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`             | Home. Import, Your Stats, Last Read, bookmark carousel, and Collection. The Collection heading and arrow link to Library.                                                                           |
| `/library`      | All uploaded manga. Search titles, filter by reading status, tag or collection, and open New Chapters for watched folders. Reuses the Home Collection cards and sort preference.                    |
| `/:slug/`       | Manga Info. Cover, totals, continue/start, and chapter search and sort. `/manga/library/info` is the Info link for a title whose slug is `library`.                                                 |
| `/:slug/chN`    | Reader. `N` is a one-based chapter index. Saved page links can include a one-based `page` and fractional `offset`. `/read/:mangaId` supports existing links.                                        |
| `/bookmarks`    | All, Manga, and Manga Chapters tabs with sorting and search across titles, chapters, and notes. Page cards show `Ch. 001` on the left and `Pg. 14` on the right. Chapter labels keep leading zeros. |
| `/app/settings` | Dedicated Settings page with Reading, Appearance, Storage, Server, and About tabs.                                                                                                                  |

Library and Manga Info put Home first in the top header, followed by Library and, on Manga Info, the manga title. The reader uses the same breadcrumb in its top toolbar. Home links to `/`. Library links to `/library`. The manga title links to Info while reading. Keep the full title in the DOM and tooltip. CSS ellipsizes it within the available space and caps its width at 15% of its bar. Windows uses its 35px caption bar for Library and Manga Info and keeps native window controls on the right.

## Design rules

- `src/style.css` orders the CSS layers. Use `src/styles/theme.css` for light and dark colors, shared radius, shadows, and transitions. The root color scheme reaches Radix portals. Use WantedSans for UI and modal titles and Instrument Serif for page headings.
- Use `btn` variants and shared dropdowns. Keep primary actions blue and destructive actions and modal Close controls red. Retain focus behavior, keyboard tabs, responsive wrapping, and reduced-motion support.
- Use the existing surface, spacing, and grid styles for new lists. Thumbnails fill clipped blocks with `object-fit: cover` and scale to 105% on parent hover using the shared transition. Reader page images retain reader fit and zoom.
- Dialogs use an overlay, a title and right-aligned actions, a muted divider, and an internal thin scrollbar when content exceeds the height limit. Keep the root scrollbar gutter stable and preserve Radix focus trapping and restoration.

## Feature behavior

- Import accepts local images and image folders. Review title, grouping, sorting, and duplicate handling before confirmation. Publish metadata and a preview cover before finishing background dimension indexing. Refresh or re-link against the same manga ID to retain saved reading positions and bookmarks.
- On Windows, drop a CBZ or ZIP archive into the upload area. The app keeps an image-only copy in its data folder and sends that copy through the folder import review. The original archive stays in place. The importer accepts stored and deflated entries and limits the expanded copy to 2 GiB.
- Reader supports continuous scroll, single page, optional two-page spreads, LTR/RTL, fitting, zoom, autoplay, and chapter navigation. Last Read resumes the active position. Title bookmarks and page bookmarks have independent mutations.
- Reader toolbar changes to mode, fit, width, or zoom apply to the current manga. **Reading settings for this manga** adds direction, spreads, first-page behavior, and a reset to the library defaults. Global settings continue to supply defaults and autoplay behavior.
- The card menu edits tags and collection membership. Use matching collection names to group titles. Linked folders can opt into watching. The visible app checks watched folders in the background and lists new entries in Library → New chapters.
- In Library, **Save smart collection** saves the current title search, status, tag, collection, and new-chapter filter. Select a saved collection to apply its rules. **Edit smart collection** saves the current rules under that collection, renames it, or removes it. Membership follows the current Library data.
- **Server library** on Home and Library opens OPDS 1 catalogs and streams comics that advertise OPDS page streaming. For Komga, use its OPDS v1 catalog URL. For Kavita, copy the OPDS URL from **3rd Party Clients**. The app keeps the connection and reading positions in memory for the current session. The browser requires a server that allows its origin to make HTTP requests. [Komga OPDS guide](https://komga.org/docs/guides/opds/) · [Kavita OPDS guide](https://wiki.kavitareader.com/guides/features/opds/)
- Settings opens from the gear in the web header, reader toolbar, or Windows title bar. **Settings → Server → Server Library** is enabled by default and saves locally. Turning it off hides the entry points, disconnects the current session, and cancels a pending server download. Previously imported downloads remain readable from the Library.
- **Download** stages the current server chapter for the standard import review. Windows keeps an app-managed copy. The web app stores pages in Cache Storage after confirmation. Downloads support up to 1,000 pages and 256 MiB per chapter.
- Bookmark notes are editable on the Bookmarks page and travel with library backups. Note search on desktop runs before pagination.
- Personal Tracker is on by default. Home places **Your Stats** immediately before **Add manga**. Settings → Reading → Personal Tracker pauses recording and hides the trigger. Overview reports manga with viewed pages, unique decoded pages viewed, and total reading time. By manga shows page count and reading time. App time shows total open, active, and idle time. History shows seven daily periods, four weekly periods, and the 100 most recent chapter visits. Idle includes hidden or unfocused time and time after five minutes without input. Open time sums app windows. Reset confirms before clearing tracker history.

## Architecture and data ownership

| Area               | Source and responsibility                                                                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Shared UI          | `src/mountApp.tsx`, `src/App.tsx`, `src/app-tsx/`, `src/reader-tsx/`, `src/settingspanel-tsx/`. React state, routing, dialogs, geometry, and reader input stay in the frontend.                                                                                                                              |
| Platform selection | Vite chooses `src/main.web.tsx` and BrowserRouter or `src/main.desktop.tsx` and HashRouter. Shared `data` imports and `@platform/useImport` resolve to the selected platform implementation.                                                                                                                 |
| Windows            | Tauri v2 and WebView2. `src/desktop/` and `src/tauri-bridge/` call typed IPC. Rust under `src-tauri/src/components/` owns authorized scanning, indexing, SQLite library state, native image resources, and atomic backup validation and restore. Reader sessions fetch active-chapter pages.                 |
| Web                | `src/web/storage.ts` owns IndexedDB library state. `src/web/indexing/` and `folderRefreshWorker.ts` move planning and folder refresh off the UI thread. A directory handle can be reused with permission. Uploads without a handle keep image access for the session.                                        |
| Local activity     | `src/readingTime.ts` backs Last Read. `src/personalTracker.ts` samples activity. `src/trackerStorage.ts` writes tracker totals, title totals, and unique page identities to a separate IndexedDB database on both platforms. The tracker toggle uses local storage. Tracker data is outside library backups. |

Keep image files at their original locations. Retain storage sync, stable manga IDs, per-chapter progress, and native file authorization. Use `npm run typecheck`, `npm run build`, and `npm run build:desktop` for frontend checks. See [verification notes](verification.md) for live checks.

Reader overrides, tags, collections, and watched-folder preferences are stored in the local app profile. The tracker stores dated activity in its existing separate IndexedDB database.
