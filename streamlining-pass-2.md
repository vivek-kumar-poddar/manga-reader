# Streamlining pass 2

1. [COMPLETED] Native folder scanning
   Shared traversal serves discovery, planning, and indexing. Filters, metadata, cancellation, traversal errors, and three import tests passed.
2. [COMPLETED] IndexedDB manga record conversion
   Migration, save, and restore share mangaRecords. Record-shape smoke covered legacy reads, covers, handles, progress and revisions; both typechecks passed.
3. [COMPLETED] Shared web page header
   WebHeader serves three routes with their original controls. Chromium verified navigation, settings, and theme controls; web build and both typechecks passed.
4. [COMPLETED] SQLite metadata and local-path lookups
   Both metadata callers and both local-path methods share their queries. All 19 database tests passed; added linked, unlinked and missing path cases to the concurrency test and reran it.
5. [COMPLETED] Native delete and clear commands
   Both IPC pairs call shared repository lifecycle methods. Legacy commands keep assets; repo commands clean them up. In-memory delete/clear and four storage tests passed.
6. [COMPLETED] Import contracts and report state
   Shared import contracts and visible state serve both hooks. Transition smoke covered discovery, preview, indexing, errors and native report resources; both typechecks passed.
7. [COMPLETED] Native image-cache paths
   Cache paths, file naming and size normalization are shared. Protocol still preserves exact size requests and containment checks. Protocol suite and nine cache tests passed.
8. [COMPLETED] Reader setting options
   Reader settings and toolbar share option lists. Chromium verified all option labels and that changing toolbar width selects Max-width. Both typechecks and web build passed.
9. [COMPLETED] Web file reads
   Web discovery and storage share readSourceFile. File identity, handle success, rejection and timeout passed; both typechecks passed.
10. [COMPLETED] Web chapter sorting
    Warm-up and worker planning use chapterComparator. Smoke verified ascending, reverse and lexical chapter/page order plus cover selection; both typechecks passed.
11. [COMPLETED] Backup import completion
    Backup entry points share completion and errors. Chromium verified valid and invalid web backups and persisted progress; mocked native IPC verified success, cancel and error. Web build passed.

Final verification passed for both production builds and TypeScript targets, Chromium smoke checks, six chapter-priority fixtures, Cargo formatting, Clippy, and all 104 Rust tests.
