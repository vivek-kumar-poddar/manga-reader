# Verification notes

These are selected results from previous work. Run checks for the files you change. [CI](../.github/workflows/ci.yml) defines the full build checks.

## Retained evidence

| Area                              | Checks recorded before the documentation cleanup                                                                                                                                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Large Windows imports             | WebView2 changed chapters while two 10,000-page imports ran. Both titles completed with zero pending dimensions.                                                                                                                                                                                                                           |
| Browser indexing                  | For a 100,000-page synthetic title, batching reduced full-title reads/writes from 97/48 to 4/3 and p95 frame interval from 66.6 ms to 16.7 ms. Blocking the planning worker exercised the fallback.                                                                                                                                        |
| Folder refresh and progress       | Windows WebView2 and Chromium checked 10,004-page refreshes. Frame p95 stayed at or below 16.8 ms and a reading position saved during the scan survived.                                                                                                                                                                                   |
| Memory and lifecycle              | Isolated profiles imported a real 10,837-page title. Desktop bookmark paging rendered 48, then 25 cards. Chromium released session files after cross-tab clears and recovered from a stalled refresh worker. An OPFS directory-handle worker failure was reproduced outside the app. Short native memory samples stabilized after warm-up. |
| Backups and reading               | Rust covered backup round trips, atomic writes, scoped reader sessions, and revision checks. Browser checks covered re-linking, bookmarks, per-title layout, watch notifications, and tracker upgrades.                                                                                                                                    |
| Archive and PDF import            | Rust fixtures covered deflated CBZ/ZIP entries, incomplete or cancelled staging, and Windows PDF rendering. The web build emitted the PDF worker.                                                                                                                                                                                          |
| OPDS                              | A local authenticated fixture covered browsing, pagination, rejected credentials, page streaming, and reopening a downloaded chapter while the server was offline. Rust covered same-origin requests, redirect rejection, and complete-only staging. No live Komga or Kavita instance was used.                                            |
| Recent UI                         | Chromium checked sortable History, live Smart Collections, and the Settings page at 320px and 1280px. Returning from Settings resumed page 2. WebView2 caption pixels matched light and dark through Settings actions and window state changes.                                                                                            |
| Last recorded build and test pass | Both frontend production builds and 115 Rust library tests passed for the Windows caption change.                                                                                                                                                                                                                                          |

The [migration roadmap](../migrate-to-rust.txt) retains unfinished work. The full pre-cleanup verification log, memory audit, and completed refactor checklist are in Git at `34aba8b`. For example, run `git show 34aba8b:docs/verification.md`.

## 143. Documentation cleanup

- Replaced mandatory migration reading with a code map in [AGENTS.md](../AGENTS.md). Consolidated user setup in [README.md](../README.md), retained open work, and verified 24 local links, 51 code pointers, and the original documents in Git. Changed Markdown passed Prettier and the diff passed the whitespace check.

## 144. Required UI/UX guidelines

- Verified that AGENTS.md requires the guide before adding, editing, or removing a feature or UI element. The guide and entry point passed Prettier, the whitespace check, and validation of all 17 local links.
