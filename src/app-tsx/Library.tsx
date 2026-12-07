import { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  BookMarked,
  Settings as Gear,
  X,
  LoaderCircle,
  Info,
  Bookmark,
} from 'lucide-react';
import { BookmarkShelf } from '../Bookmarks';
import Dropdown from '../Dropdown';
import DailyWelcome from '../DailyWelcome';
import { mangaPath, mangaDetailsPath } from '../paths';
import { SupportedDialog, Modal } from '../ImportDialogs';
import { APP_VERSION } from '../updates';
import { desktopAPI } from '../tauriBridge';
import {
  deleteManga,
  getMangaBookmarkedIds,
  toggleMangaBookmark as toggleMangaBookmarkRepo,
  markAllChapters,
  access,
  syncChannel,
  errorMessage,
  type Summary,
  type Settings,
  type ScanState,
} from '../data';
import { useApp } from './AppContext';
import { IconButton } from './IconButton';
import { ThemeButton } from './ThemeButton';
import { Cover } from './Cover';
import { CardMenu } from './CardMenu';
import { DateTooltip, formatAddedDate } from './DateTooltip';
import { CalendarIcon, UploadIcon, AddMangaIcon } from './Icons';

export function Library({
  busy,
  scan,
  drop,
  cancel,
}: {
  busy: boolean;
  scan: ScanState;
  drop: (items: DataTransferItem[]) => void;
  cancel: () => void;
}) {
  const { library, pick, relink, notify, refresh, openSettings, settings, setSettings } = useApp();
  const shelfSort = settings.shelfSort || 'recent';
  const [sortedIds, setSortedIds] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    if (desktopAPI.isDesktop && desktopAPI.sqliteGetLibraryView) {
      void desktopAPI
        .sqliteGetLibraryView(shelfSort)
        .then((view) => {
          if (!live) return;
          setSortedIds(view.sortedIds);
          setBookmarkedIds(new Set(view.mangaBookmarkedIds));
          setNeeds(new Set(view.inaccessibleIds));
        })
        .catch(() => {
          if (live) setSortedIds(library.map((m) => m.id));
        });
      return () => {
        live = false;
      };
    }
    const payload = library.map((m) => ({
      id: m.id,
      title: m.title,
      addedAt: m.addedAt,
      updatedAt: m.updatedAt,
      chaptersRead: m.chaptersRead,
      chapterCount: m.chapterCount,
    }));
    void desktopAPI
      .sortLibraryEntries(payload, shelfSort)
      .then((ids) => {
        if (live) setSortedIds(ids);
      })
      .catch(() => {
        if (live) setSortedIds(library.map((m) => m.id));
      });
    return () => {
      live = false;
    };
  }, [library, shelfSort]);

  const sortedLibrary = useMemo(() => {
    if (!sortedIds.length) return library;
    const byId = new Map(library.map((m) => [m.id, m]));
    const ordered: Summary[] = [];
    const seen = new Set<string>();
    for (const id of sortedIds) {
      const item = byId.get(id);
      if (item && !seen.has(id)) {
        seen.add(id);
        ordered.push(item);
      }
    }
    for (const item of library) {
      if (!seen.has(item.id)) {
        ordered.push(item);
      }
    }
    return ordered;
  }, [library, sortedIds]);

  const [drag, setDrag] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [needs, setNeeds] = useState<Set<string>>(new Set());
  const [supported, setSupported] = useState(false);
  const [removeId, setRemoveId] = useState<string>();
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const nav = useNavigate();

  const showUploadZone = library.length === 0 || uploadOpen || busy;
  const canPickWhileIndexing = scan.phase === 'index';

  useEffect(() => {
    if (library.length === 0) {
      setUploadOpen(false);
    }
  }, [library.length]);

  useEffect(() => {
    if (!showUploadZone) {
      setDrag(false);
    }
  }, [showUploadZone]);

  useEffect(() => {
    let live = true;
    function updateBookmarkedIds() {
      void getMangaBookmarkedIds().then((ids) => {
        if (live) setBookmarkedIds(ids);
      });
    }
    if (!desktopAPI.isDesktop) {
      updateBookmarkedIds();
    }
    const onSync = (e: MessageEvent) => {
      if (e.data?.type === 'progress' || e.data?.type === 'library') updateBookmarkedIds();
    };
    syncChannel?.addEventListener('message', onSync);
    return () => {
      live = false;
      syncChannel?.removeEventListener('message', onSync);
    };
  }, [library]);

  async function toggleMangaBookmark(m: Summary, e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    const wasBookmarked = bookmarkedIds.has(m.id);
    try {
      const isBookmarked = await toggleMangaBookmarkRepo(m.id);
      if (isBookmarked === wasBookmarked) return;
      setBookmarkedIds((prev) => {
        const next = new Set(prev);
        if (isBookmarked) next.add(m.id);
        else next.delete(m.id);
        return next;
      });
      await refresh();
      notify(isBookmarked ? `Bookmarked ${m.title}.` : 'Bookmark removed.');
    } catch (err) {
      notify(errorMessage(err));
    }
  }

  useEffect(() => {
    let live = true;
    let revision = 0;
    function checkAccess() {
      const current = ++revision;
      if (desktopAPI.isDesktop && desktopAPI.checkLibraryAccess) {
        const ids = library.map((m) => m.id);
        if (ids.length === 0) {
          setNeeds(new Set());
          return;
        }
        void desktopAPI.checkLibraryAccess(ids).then(
          (inaccessible) => live && current === revision && setNeeds(new Set(inaccessible)),
          () => live && current === revision && setNeeds(new Set()),
        );
        return;
      }
      void Promise.all(library.map(async (m) => (!(await access(m)) ? m.id : ''))).then(
        (ids) => live && current === revision && setNeeds(new Set(ids.filter(Boolean))),
      );
    }
    function onVisible() {
      if (document.visibilityState === 'visible') checkAccess();
    }
    if (!desktopAPI.isDesktop) {
      checkAccess();
    }
    window.addEventListener('focus', checkAccess);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      window.removeEventListener('focus', checkAccess);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [library]);

  async function mark(id: string, read: boolean) {
    await markAllChapters(id, read);
    await refresh();
  }

  async function remove() {
    if (!removeId) return;
    await deleteManga(removeId);
    setRemoveId(undefined);
    await refresh();
    notify('Manga removed.');
  }

  return (
    <>
      <div className="header-wrap">
        <header className="library-header">
          <Link to="/" className="brand">
            <BookOpen size={23} strokeWidth={1.5} />
            <span>
              Reader<span className="brand-period">.</span>
            </span>
          </Link>
          <div className="header-actions">
            <Link
              className="btn icon library-bookmarks-btn"
              to="/bookmarks"
              aria-label="Bookmarks"
              title="Bookmarks"
            >
              <BookMarked size={19} />
            </Link>
            <ThemeButton />
            <IconButton className="library-settings-btn" label="Settings" onClick={openSettings}>
              <Gear size={19} />
            </IconButton>
          </div>
        </header>
      </div>
      <main className="library-main">
        <div className="page-heading library-page-heading">
          <div>
            <h1>Your library</h1>
            <DailyWelcome />
          </div>
          {library.length > 0 && (
            <button
              type="button"
              className={'btn blue upload-menu-btn' + (uploadOpen ? ' is-open' : '')}
              aria-expanded={showUploadZone}
              aria-controls={showUploadZone ? 'library-upload-zone' : undefined}
              disabled={busy && !canPickWhileIndexing}
              onClick={() => setUploadOpen((prev) => !prev)}
            >
              {uploadOpen ? (
                <>
                  <X size={18} aria-hidden="true" />
                  <span>Close Upload</span>
                </>
              ) : (
                <>
                  <AddMangaIcon />
                  <span>Add New Manga</span>
                </>
              )}
            </button>
          )}
        </div>
        {showUploadZone && (
          <div
            id="library-upload-zone"
            aria-busy={busy}
            onClick={(e) => {
              if (
                (!busy || canPickWhileIndexing) &&
                !(e.target as HTMLElement).closest('button,a')
              ) {
                void pick();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy || canPickWhileIndexing) setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if ((!busy || canPickWhileIndexing) && !desktopAPI.isDesktop)
                drop(Array.from(e.dataTransfer.items));
            }}
            className={drag ? 'upload-zone dragging' : 'upload-zone'}
          >
            {busy ? (
              <>
                <LoaderCircle className="spin" size={26} />
                <strong className="index-count" aria-live="polite">
                  {scan.phase === 'index' ? 'Savingâ€¦' : `${scan.done} found`}
                </strong>
                <span>
                  {scan.phase === 'index' ? 'Adding to your libraryâ€¦' : 'Preparing your mangaâ€¦'}
                </span>
                <span className="subtle">{scan.title}</span>
                {canPickWhileIndexing && (
                  <button className="btn blue choose-manga-folder-btn" onClick={() => void pick()}>
                    Choose a folder
                  </button>
                )}
                <button className="btn secondary cancel-import-btn" onClick={cancel}>
                  Cancel import
                </button>
              </>
            ) : (
              <>
                <h2 className="upload-area-title">
                  {drag ? 'Drop your stories here' : 'Make room for a good story'}
                </h2>
                <p>Drop manga folders here, or choose your files.</p>
                <div className="upload-buttons">
                  <button className="btn blue choose-manga-folder-btn" onClick={() => void pick()}>
                    <span className="btn-label">Choose a folder</span>
                    <span className="btn-icon-divider" aria-hidden="true">
                      <UploadIcon size={16} />
                    </span>
                  </button>
                  <button
                    className="btn secondary supported-imports-btn"
                    onClick={() => setSupported(true)}
                  >
                    <span className="btn-label">Whatâ€™s supported</span>
                    <span className="btn-icon-divider" aria-hidden="true">
                      <Info size={16} />
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {library.length > 0 && (
          <>
            <BookmarkShelf carousel />
            <div className="shelf-toolbar">
              <div className="collection-heading">
                <h2>
                  {library.length === 1
                    ? '1 manga on your shelf.'
                    : `${library.length} manga on your shelf.`}
                </h2>
                <span>Saved on this device</span>
              </div>
              {library.length > 1 && (
                <label className="shelf-sort">
                  <Dropdown
                    className="manga-shelf-sort-select"
                    aria-label="Sort manga shelf"
                    value={shelfSort}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        shelfSort: e.target.value as Settings['shelfSort'],
                      })
                    }
                  >
                    <option value="recent">Recent activity</option>
                    <option value="title">Title Aâ€“Z</option>
                    <option value="added">Newest added</option>
                    <option value="progress">Most completed</option>
                  </Dropdown>
                </label>
              )}
            </div>
            <div className="manga-grid">
              {sortedLibrary.map((m) => {
                const openManga = async () => {
                  if (needs.has(m.id)) {
                    const ok = await relink(m);
                    if (!ok) return;
                  }
                  nav(mangaPath(m));
                };

                return (
                  <article className="manga-card" key={m.id}>
                    <div
                      className="manga-card-left"
                      role="button"
                      tabIndex={-1}
                      aria-hidden="true"
                      onClick={openManga}
                    >
                      <Cover m={m} size={512} />
                    </div>
                    <div className="manga-card-right">
                      <div
                        className="manga-open"
                        role="button"
                        tabIndex={0}
                        onClick={openManga}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openManga();
                          }
                        }}
                        aria-label={
                          (m.hasProgress ? 'Continue reading ' : 'Start reading ') + m.title
                        }
                      >
                        <div className="manga-card-right-top">
                          <div className="manga-card-title-row">
                            <h3 title={m.title}>{m.title}</h3>
                            <span className="manga-card-counter">
                              {m.chaptersRead} / {m.chapterCount}
                            </span>
                          </div>
                          <div className="reading-progress">
                            <span
                              style={{
                                width: (100 * m.chaptersRead) / Math.max(1, m.chapterCount) + '%',
                              }}
                            />
                          </div>
                        </div>
                        <div className="manga-card-right-bottom">
                          <DateTooltip timestamp={m.addedAt}>
                            <CalendarIcon className="manga-card-calendar-icon" />
                            <span className="manga-card-date">{formatAddedDate(m.addedAt)}</span>
                          </DateTooltip>
                          <button
                            type="button"
                            className={
                              'btn icon manga-bookmark-btn' +
                              (bookmarkedIds.has(m.id) ? ' bookmarked delete' : '')
                            }
                            onClick={(e) => void toggleMangaBookmark(m, e)}
                            title={
                              bookmarkedIds.has(m.id) ? 'Remove bookmark' : 'Bookmark this title'
                            }
                            aria-label={
                              bookmarkedIds.has(m.id) ? 'Remove bookmark' : 'Bookmark this title'
                            }
                            aria-pressed={bookmarkedIds.has(m.id)}
                          >
                            <Bookmark
                              size={16}
                              fill={bookmarkedIds.has(m.id) ? 'currentColor' : 'none'}
                            />
                          </button>
                        </div>
                      </div>
                      <div className="manga-card-bottom">
                        {needs.has(m.id) ? (
                          <button
                            type="button"
                            className="relink-needed-btn"
                            onClick={async (e) => {
                              e.stopPropagation();
                              try {
                                const allowed = await relink(m);
                                if (allowed) {
                                  setNeeds((prev) => {
                                    const next = new Set(prev);
                                    next.delete(m.id);
                                    return next;
                                  });
                                  await refresh();
                                }
                              } catch (err) {
                                notify(errorMessage(err));
                              }
                            }}
                            title="Grant access or re-link folder"
                          >
                            Re-link needed
                          </button>
                        ) : (
                          <Link
                            className="btn icon manga-info-btn"
                            to={mangaDetailsPath(m)}
                            aria-label={'Info for ' + m.title}
                          >
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="18"
                              height="18"
                              fill="none"
                              stroke="currentColor"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="2"
                              color="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <circle cx="12" cy="12" r="10" />
                              <path d="M12 16v-4m.125-3.75H12m.25 0a.25.25 0 1 0-.5 0 .25.25 0 0 0 .5 0" />
                            </svg>
                            <span>Info</span>
                          </Link>
                        )}
                        <CardMenu
                          title={m.title}
                          needsRelink={needs.has(m.id)}
                          onRelink={() => void relink(m)}
                          onMarkRead={() =>
                            void mark(m.id, true).catch((e) => notify(errorMessage(e)))
                          }
                          onMarkUnread={() =>
                            void mark(m.id, false).catch((e) => notify(errorMessage(e)))
                          }
                          onRemove={() => {
                            if (settings.confirmDelete) {
                              setRemoveId(m.id);
                            } else {
                              void deleteManga(m.id)
                                .then(refresh)
                                .then(() => notify('Manga removed.'))
                                .catch((e) => notify(errorMessage(e)));
                            }
                          }}
                        />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}

        <footer className="library-footer">
          <span>By Vivek Kr. Poddar Â· v{APP_VERSION}</span>
          <span>A quieter way to read.</span>
        </footer>
      </main>
      <SupportedDialog open={supported} onClose={() => setSupported(false)} />
      <Modal
        open={!!removeId}
        onClose={() => setRemoveId(undefined)}
        title="Remove this title?"
        className="confirm-modal destructive-confirm"
        description="Only this titleâ€™s saved metadata, cover, bookmarks, and reading progress will be removed. Your original files stay untouched."
      >
        <div className="button-row">
          <button
            className="btn delete confirm-remove-manga-btn"
            onClick={() => void remove().catch((e) => notify(errorMessage(e)))}
          >
            Remove title
          </button>
          <button
            className="btn secondary cancel-remove-manga-btn"
            onClick={() => setRemoveId(undefined)}
          >
            Cancel
          </button>
        </div>
      </Modal>
    </>
  );
}
