# Streamlining progress

1. [COMPLETED] Native scan registration guards
   ScanHandle now owns unregister-on-drop. Cancellation, same-ID replacement, batch runner test, and Cargo fmt passed.
2. [COMPLETED] Thumbnail visibility observers
   observeThumbnail serves covers and bookmarks. Fake observer verified one-shot, fallback, unsubscribe, and disconnect; both typechecks passed.
3. [COMPLETED] Browser Blob downloads
   downloadBlob serves reports, backups and diagnostics. Stub DOM verified click, filename, delayed revocation, and cleanup after click failure; both typechecks passed.
4. [COMPLETED] Desktop data exports and Vite mappings
   data.ts re-exports the desktop facade; Vite shares platform mappings. Both production builds passed, and resolver checks covered both targets and HTML entry transforms.
5. [COMPLETED] Import discovery and preview
   useImportDiscovery serves both hooks with platform callbacks. Stubbed React verified progress, stale reads, cancellation during target lookup, cleanup, empty input, and diagnostics; both typechecks passed.
6. [COMPLETED] Chapter grouping and cover detection
   Shared path classification in TS and Rust. Native grouping and import tests passed; web plan smoke covered nested paths, multiple covers and single-cover chapters; both typechecks passed.
7. [COMPLETED] Reading-position matching
   Shared exact-path and unique-leaf lookup while preserving platform fallbacks. Rust matcher and validation tests, TS policy smoke checks, and both typechecks passed.
8. [COMPLETED] Native settings commands and frontend normalization overlap
   Both IPC pairs use shared SQLite functions. TS parsers share common fields and keep their range policies. Native settings round-trip, TS comparisons against HEAD, and both typechecks passed.
9. [COMPLETED] Binary IPC conversion
   toArrayBuffer shares IPC conversion; file readers retain numeric arrays and thumbnails retain empty filtering. Full buffers, slices, invalid, empty and shared-backed views tested; both typechecks passed.
10. [COMPLETED] Browser image loading
    Dimensions and thumbnails share browser image loading. Fake Image/canvas smoke verified decode, preflight, resize, error, timeout, cancellation, and cleanup; both typechecks passed.
11. [COMPLETED] React mounting and Unix timestamps
    Shared React mount and native Unix-millisecond clock. Stub DOM verified both routers, legacy hash redirect and desktop reveal. Both typechecks and 103 Rust tests passed.
12. [COMPLETED] Shared chapter-priority fixtures
    Web uses the extracted production ordering function. Six shared fixtures passed in Node and Rust; CI now runs both sides. Both typechecks passed.

Final verification passed for both production builds, both TypeScript targets, Clippy, Cargo formatting, and all 101 Rust tests.
