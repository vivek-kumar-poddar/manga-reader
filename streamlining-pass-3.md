# Streamlining pass 3

1. [COMPLETED] Web storage forwarding
   Removed the forwarding object. Both typechecks passed; mocked repository tests covered replacement, method binding, defaults, and backup exports.
2. [COMPLETED] Native chapter preparation
   Both adapters use prepareNativeChapter. Mock IPC covered page metadata, revision, progress, missing pages, and cancellation; both typechecks passed.
3. [COMPLETED] SQLite progress and bookmark queries
   Reader and bulk writes share SQL. Bookmark operations share insert, lookup and decoding while keeping transactions. All 19 database tests passed.
4. [COMPLETED] Storage sync subscriptions
   App and storage listeners use a typed subscription with their original filters. Two BroadcastChannel instances verified local and remote delivery, invalid events, and unsubscribe; both typechecks passed.
5. [COMPLETED] Native save dialogs
   Both commands use the shared destination picker and keep their extension allowlists and write paths. Extension, backup round-trip and atomic-write tests passed.
6. [COMPLETED] Native cancellation and progress
   Shared scan cancellation predicate, taskbar fractions, and phase-aware throttling. Timing boundaries, cancellation and eight import-related tests passed.
7. [COMPLETED] Manga and summary validation
   Manga and summary parsers share metadata normalization. Baseline comparisons covered malformed records, timestamp and revision defaults, and hardware-pointer policies; both typechecks passed.
8. [COMPLETED] Playback settings
   Both UI surfaces and web validation share playback presets and bounds. Checked labels, custom mode, fallbacks and clamping; both typechecks passed.
9. [COMPLETED] Tauri error decoding
   Removed duplicate Tauri error parsing. Object, JSON, plain-text and fallback cases matched baseline; both typechecks passed.
10. [COMPLETED] Bookmark sorting
    Title and chapter sorting share a comparator. All sort modes matched baseline on numeric titles, timestamps and chapter/page ties; both typechecks passed.
11. [COMPLETED] Verified dead files and code
    Removed the unused validation shim, native validation wrapper, unused alias entries, local-only sync registry, and the two completed task trackers. Strict typechecks, both builds, Chromium cross-tab import, and playback checks passed.

Final verification passed for both production builds, strict TypeScript checks, Chromium cross-tab and playback smoke checks, six chapter-priority cases, Cargo formatting, Clippy, and all 106 Rust tests.
