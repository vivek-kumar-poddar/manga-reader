# Manga Reader app reference

## Routes and navigation

| Route        | Contents                                                                                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`          | Home. Import, Your Stats, Last Read, bookmark carousel, and Collection. The Collection heading and arrow link to Library.                                                              |
| `/library`   | All uploaded manga. Reuses the Home Collection grid, sort preference, covers, progress, title bookmark, Info, and card actions. The page uses the Manga Info content width and gutter. |
| `/:slug/`    | Manga Info. Cover, totals, continue/start, and chapter search and sort. `/manga/library/info` is the Info link for a title whose slug is `library`.                                    |
| `/:slug/chN` | Reader. `N` is a one-based chapter index. Saved page links can include a one-based `page` and fractional `offset`. `/read/:mangaId` supports existing links.                           |
| `/bookmarks` | All, Manga, and Manga Chapters tabs with sorting. Page bookmark cards show `Ch. 001` on the left and `Pg. 14` on the right. Chapter labels keep leading zeros.                         |

Library and Manga Info put Home first in the top header, followed by Library and, on Manga Info, the manga title. The reader uses the same breadcrumb in its top toolbar. Home links to `/`. Library links to `/library`. The manga title links to Info while reading. Keep the full title in the DOM and tooltip. CSS ellipsizes it within the available space and caps its width at 15% of its bar. Windows uses its 35px caption bar for Library and Manga Info and keeps native window controls on the right.

## Design rules

- `src/style.css` orders the CSS layers. Use `src/styles/theme.css` for light and dark colors, shared radius, shadows, and transitions. The root color scheme reaches Radix portals. Use WantedSans for UI and modal titles and Instrument Serif for page headings.
- Use `btn` variants and shared dropdowns. Keep primary actions blue and destructive actions and modal Close controls red. Retain focus behavior, keyboard tabs, responsive wrapping, and reduced-motion support.
- Use the existing surface, spacing, and grid styles for new lists. Thumbnails fill clipped blocks with `object-fit: cover` and scale to 105% on parent hover using the shared transition. Reader page images retain reader fit and zoom.
- Dialogs use an overlay, a title and right-aligned actions, a muted divider, and an internal thin scrollbar when content exceeds the height limit. Keep the root scrollbar gutter stable and preserve Radix focus trapping and restoration.

## Feature behavior

- Import accepts local images and image folders. Review title, grouping, sorting, and duplicate handling before confirmation. Publish metadata and a preview cover before finishing background dimension indexing. Refresh or re-link against the same manga ID to retain saved reading positions and bookmarks.
- Reader supports continuous scroll, single page, optional two-page spreads, LTR/RTL, fitting, zoom, autoplay, and chapter navigation. Last Read resumes the active position. Title bookmarks and page bookmarks have independent mutations.
- Personal Tracker is on by default. Home places **Your Stats** immediately before **Add manga**. Settings → Reading → Personal Tracker pauses recording and hides the trigger. Overview reports manga with viewed pages, unique decoded pages viewed, and total reading time. By manga shows page count and reading time. App time shows total open, active, and idle time. Idle includes hidden or unfocused time and time after five minutes without input. Open time sums app windows. Reset confirms before clearing tracker history.

## Architecture and data ownership

| Area               | Source and responsibility                                                                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Shared UI          | `src/mountApp.tsx`, `src/App.tsx`, `src/app-tsx/`, `src/reader-tsx/`, `src/settingspanel-tsx/`. React state, routing, dialogs, geometry, and reader input stay in the frontend.                                                                                                                              |
| Platform selection | Vite chooses `src/main.web.tsx` and BrowserRouter or `src/main.desktop.tsx` and HashRouter. Shared `data` imports and `@platform/useImport` resolve to the selected platform implementation.                                                                                                                 |
| Windows            | Tauri v2 and WebView2. `src/desktop/` and `src/tauri-bridge/` call typed IPC. Rust under `src-tauri/src/components/` owns authorized scanning, indexing, SQLite library state, native image resources, and atomic backup validation and restore. Reader sessions fetch active-chapter pages.                 |
| Web                | `src/web/storage.ts` owns IndexedDB library state. `src/web/indexing/` and `folderRefreshWorker.ts` move planning and folder refresh off the UI thread. A directory handle can be reused with permission. Uploads without a handle keep image access for the session.                                        |
| Local activity     | `src/readingTime.ts` backs Last Read. `src/personalTracker.ts` samples activity. `src/trackerStorage.ts` writes tracker totals, title totals, and unique page identities to a separate IndexedDB database on both platforms. The tracker toggle uses local storage. Tracker data is outside library backups. |

Keep image files at their original locations. Retain storage sync, stable manga IDs, per-chapter progress, and native file authorization. Use `npm run typecheck`, `npm run build`, and `npm run build:desktop` for frontend checks. See [verification notes](verification.md) for live checks.
