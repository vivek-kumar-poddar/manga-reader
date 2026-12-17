import { ServerLibrary } from '../opds/ServerLibrary';
import { LastRead } from './LastRead';
import { lastTitle } from '../readingTime';
import { subscribeStorageSync } from '../sync';
import { WebHeader } from './WebHeader';
import { useState, useLayoutEffect, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Trash2,
  FolderUp,
  X,
  LoaderCircle,
  Info,
  Bookmark,
  ArrowRight,
  ChartNoAxesColumnIncreasing,
  Server,
} from 'lucide-react';
import { BookmarkShelf } from '../Bookmarks';
import Dropdown from '../Dropdown';
import SearchField from '../SearchField';
import DailyWelcome from '../DailyWelcome';
import { libraryPath, mangaPath, mangaDetailsPath, statsPath } from '../paths';
import { SupportedDialog } from '../ImportDialogs';
import { Modal } from '../Modal';
import { APP_VERSION } from '../updates';
import { desktopAPI } from '../tauriBridge';
import {
  deleteManga,
  getMangaBookmarkedIds,
  toggleMangaBookmark as toggleMangaBookmarkRepo,
  markAllChapters,
  access,
  errorMessage,
  type Summary,
  type Settings,
  type ScanState,
} from '../data';
import { useApp } from './AppContext';
import { Cover } from './Cover';
import { CardMenu } from './CardMenu';
import { DateTooltip, formatAddedDate } from './DateTooltip';
import { CalendarIcon, UploadIcon, AddMangaIcon } from './Icons';
import { IconButton } from './IconButton';
import { useTrackerEnabled } from '../personalTracker';
import { OrganizeTitle } from './OrganizeTitle';
import { EditManga } from './EditManga';
import { ReadingQueue } from './ReadingQueue';
import { toggleQueuedTitle, useReadingQueue } from '../readingQueue';
import { BulkLibraryActions } from './BulkLibraryActions';
import { organizationKey, useTitleOrganization } from './titleOrganization';
import { canWatchFolder } from './watchedFolders';
import { NewChapters } from './NewChapters';
import {
  SmartCollections,
  defaultLibraryFilters,
  useSmartCollections,
  type LibraryFilters,
} from './SmartCollections';

export function Library({
  collectionOnly = false,
  discovery,
  indexing,
  drop,
  cancel,
  openServerLibrary,
}: {
  collectionOnly?: boolean;
  discovery?: ScanState;
  indexing: boolean;
  drop: (items: DataTransferItem[]) => void;
  cancel: () => void;
  openServerLibrary?: () => void;
}) {
  const {
    library,
    pick,
    relink,
    reindexFolder,
    watchedFolders,
    notify,
    refresh,
    openSettings,
    settings,
    setSettings,
  } = useApp();
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  const shelfSort = settings.shelfSort || 'recent';
  const trackerEnabled = useTrackerEnabled();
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
    if (shelfSort === 'title') {
      return [...library].sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }),
      );
    }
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
  }, [library, sortedIds, shelfSort]);

  const [drag, setDrag] = useState(false);
  const [serverOpen, setServerOpen] = useState(false);
  const [serverConnected, setServerConnected] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [needs, setNeeds] = useState<Set<string>>(new Set());
  const [supported, setSupported] = useState(false);
  const [removeId, setRemoveId] = useState<string>();
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState(defaultLibraryFilters);
  const [smartCollectionId, setSmartCollectionId] = useState<string>();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [collectionHelpOpen, setCollectionHelpOpen] = useState(false);
  const collectionHelpBtnRef = useRef<HTMLButtonElement>(null);
  const smartCollections = useSmartCollections();
  const smartCollection = smartCollections.find(({ id }) => id === smartCollectionId);
  const [organizing, setOrganizing] = useState<Summary>();
  const [editing, setEditing] = useState<Summary>();
  const queue = useReadingQueue();
  const [queueOpen, setQueueOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const selectedTitles = library.filter(({ id }) => selection.has(id));
  const organization = useTitleOrganization(library, collectionOnly);
  const tagAvailable = organization.tags.some(([key]) => key === filters.tag);
  const collectionAvailable = organization.collections.some(([key]) => key === filters.collection);
  const activeTag = smartCollection || tagAvailable ? filters.tag : '';
  const activeCollection = smartCollection || collectionAvailable ? filters.collection : '';
  const filterCount = [
    filters.status !== 'all',
    activeTag,
    activeCollection,
    filters.newChapters,
  ].filter(Boolean).length;
  const nav = useNavigate();

  function updateFilters(update: Partial<LibraryFilters>) {
    setFilters((previous) => ({ ...previous, ...update }));
  }

  const visibleLibrary = useMemo(() => {
    if (!collectionOnly) return sortedLibrary;
    const words = filters.search
      .trim()
      .normalize('NFKC')
      .toLocaleLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const newChapterIds = new Set(watchedFolders.entries.map(({ manga }) => manga.id));
    return sortedLibrary.filter((manga) => {
      const complete = manga.chapterCount > 0 && manga.chaptersRead >= manga.chapterCount;
      const started = manga.hasProgress || manga.chaptersRead > 0;
      if (filters.status === 'completed' && !complete) return false;
      if (filters.status === 'reading' && (!started || complete)) return false;
      if (filters.status === 'unread' && started) return false;
      if (filters.status === 'has-unread' && manga.chaptersRead >= manga.chapterCount) return false;
      if (filters.status === 'bookmarked' && !bookmarkedIds.has(manga.id)) return false;
      if (filters.newChapters && !newChapterIds.has(manga.id)) return false;
      const labels = organization.byTitle.get(manga.id);
      if (activeTag && !labels?.tags.some((label) => organizationKey(label) === activeTag))
        return false;
      if (
        activeCollection &&
        !labels?.collections.some((label) => organizationKey(label) === activeCollection)
      ) {
        return false;
      }
      const title = manga.title.normalize('NFKC').toLocaleLowerCase();
      return words.every((word) => title.includes(word));
    });
  }, [
    activeCollection,
    activeTag,
    bookmarkedIds,
    collectionOnly,
    filters,
    organization,
    sortedLibrary,
    watchedFolders.entries,
  ]);

  const showUploadZone = library.length === 0 || uploadOpen || Boolean(discovery);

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

    const unsubscribe = subscribeStorageSync(updateBookmarkedIds);
    return () => {
      live = false;
      unsubscribe();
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

  const recentId = lastTitle();
  const recent =
    library.find((m) => m.id === recentId) ??
    library.reduce<Summary | undefined>(
      (best, m) => (m.hasProgress && (!best || m.updatedAt > best.updatedAt) ? m : best),
      undefined,
    );
  async function openTitle(m: Summary) {
    if (needs.has(m.id) && !(await relink(m))) return;
    nav(mangaPath(m));
  }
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

  const serverLibrary = openServerLibrary && (
    <button
      type="button"
      className="btn secondary open-server-library-btn"
      onClick={openServerLibrary}
    >
      <Server aria-hidden="true" /> Server library
    </button>
  );

  return (
    <>
      <WebHeader page={collectionOnly ? 'collection' : 'library'} onOpenSettings={openSettings} />
      <main className={collectionOnly ? 'library-main collection-page' : 'library-main'}>
        {collectionOnly ? (
          <>
            <div className="collection-page-heading">
              <div className="collection-title-group">
                <h1>Library</h1>
                <IconButton
                  buttonRef={collectionHelpBtnRef}
                  className="collection-help-btn"
                  label="How smart collections and filters work"
                  onClick={() => setCollectionHelpOpen(true)}
                >
                  <Info aria-hidden="true" />
                </IconButton>
              </div>
              {serverLibrary}
            </div>
            {library.length === 0 && (
              <SmartCollections
                collections={smartCollections}
                active={smartCollection}
                filters={{ ...filters, tag: activeTag, collection: activeCollection }}
                select={(collection) => {
                  setSmartCollectionId(collection?.id);
                  setFilters(collection?.filters ?? defaultLibraryFilters);
                }}
              />
            )}
          </>
        ) : (
          <>
            <div className="page-heading library-page-heading">
              <div>
                <h1>Your library</h1>
                <DailyWelcome />
              </div>
              <div className="header-actions">
                {indexing && (
                  <button className="btn delete cancel-import-btn" onClick={cancel}>
                    Cancel import
                  </button>
                )}
                {openServerLibrary && (
                  <button
                    type="button"
                    className="btn secondary server-toggle"
                    aria-expanded={serverOpen}
                    aria-controls="home-server-library"
                    aria-description={serverConnected ? 'Connected' : undefined}
                    onClick={() => setServerOpen((open) => !open)}
                  >
                    <Server aria-hidden="true" />
                    Server
                    {serverConnected && <span className="server-active-dot" aria-hidden="true" />}
                  </button>
                )}
                {trackerEnabled && (
                  <Link
                    className="btn secondary your-stats-btn"
                    to={statsPath}
                    state={{ backToPreviousPage: true }}
                  >
                    <ChartNoAxesColumnIncreasing aria-hidden="true" /> Your Stats
                  </Link>
                )}
                {library.length > 0 && (
                  <button
                    type="button"
                    className={'btn upload-menu-btn' + (uploadOpen ? ' delete is-open' : ' blue')}
                    aria-expanded={showUploadZone}
                    aria-controls="library-upload-zone"
                    disabled={Boolean(discovery)}
                    onClick={() => setUploadOpen((prev) => !prev)}
                  >
                    {uploadOpen ? (
                      <>
                        <X size={18} aria-hidden="true" />
                        <span>Hide upload</span>
                      </>
                    ) : (
                      <>
                        <AddMangaIcon />
                        <span>Add manga</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
            <ServerLibrary
              id="home-server-library"
              hidden={!serverOpen}
              onConnectionChange={setServerConnected}
            />
            <div className="upload-fold" inert={!showUploadZone}>
              <div>
                <div
                  id="library-upload-zone"
                  aria-busy={Boolean(discovery)}
                  onClick={(e) => {
                    if (!discovery && !(e.target as HTMLElement).closest('button,a')) {
                      void pick();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!discovery) setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    if (!discovery && !desktopAPI.isDesktop) drop(Array.from(e.dataTransfer.items));
                  }}
                  className={drag ? 'upload-zone dragging' : 'upload-zone'}
                >
                  {discovery ? (
                    <>
                      <LoaderCircle className="spin" size={26} />
                      <strong className="index-count" aria-live="polite">
                        {discovery.done} found
                      </strong>
                      <span>Preparing your manga…</span>
                      <span className="subtle">{discovery.title}</span>
                      <button className="btn delete cancel-import-btn" onClick={cancel}>
                        Cancel import
                      </button>
                    </>
                  ) : (
                    <>
                      <FolderUp className="upload-symbol" />
                      <h2 className="upload-area-title">
                        {drag ? 'Drop your stories here' : 'Add manga to your library'}
                      </h2>
                      <p>
                        {desktopAPI.stageComicArchive
                          ? 'Drop a folder, CBZ, ZIP, or PDF here, or choose a folder from your device.'
                          : 'Drop a folder or PDF here, or choose a folder from your device.'}
                      </p>
                      <div className="upload-buttons">
                        <button
                          className="btn blue choose-manga-folder-btn"
                          onClick={() => void pick()}
                        >
                          <span className="btn-label">Choose a folder</span>
                          <span className="btn-icon-divider" aria-hidden="true">
                            <UploadIcon size={16} />
                          </span>
                        </button>
                        <button
                          className="btn secondary supported-imports-btn"
                          onClick={() => setSupported(true)}
                        >
                          <span className="btn-label">What’s supported</span>
                          <span className="btn-icon-divider" aria-hidden="true">
                            <Info size={16} />
                          </span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {library.length > 0 && (
          <>
            {!collectionOnly && recent && (
              <LastRead key={recent.id} m={recent} onContinue={() => void openTitle(recent)} />
            )}
            {!collectionOnly && <BookmarkShelf carousel />}
            {collectionOnly && (
              <div className="collection-filters" role="search" aria-label="Library">
                <SearchField
                  className="collection-search"
                  aria-label="Search manga titles"
                  placeholder="Search titles"
                  value={filters.search}
                  onChange={(event) => updateFilters({ search: event.currentTarget.value })}
                />

                <div className="filter-actions">
                  <button
                    type="button"
                    className={filtersOpen ? 'btn close-btn' : 'btn secondary'}
                    aria-expanded={filtersOpen}
                    aria-controls="library-filter-panel"
                    onClick={() => setFiltersOpen((open) => !open)}
                  >
                    {filtersOpen ? 'Hide filters' : 'Filters'}
                    {filterCount > 0 && ` (${filterCount})`}
                  </button>
                  {(filterCount > 0 || filters.search || smartCollection) && (
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => {
                        setSmartCollectionId(undefined);
                        setFilters(defaultLibraryFilters);
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
                <div
                  id="library-filter-panel"
                  className="library-filter-panel"
                  hidden={!filtersOpen}
                >
                  <div className="filter-options">
                    <label htmlFor="library-status">Reading status</label>
                    <Dropdown
                      id="library-status"
                      aria-label="Reading status"
                      value={filters.status}
                      onChange={(event) =>
                        updateFilters({ status: event.target.value as LibraryFilters['status'] })
                      }
                    >
                      <option value="all">All titles</option>
                      <option value="unread">Unread</option>
                      <option value="has-unread">Has unread chapters</option>
                      <option value="reading">In progress</option>
                      <option value="completed">Completed</option>
                      <option value="bookmarked">Bookmarked</option>
                    </Dropdown>
                    {(organization.collections.length > 0 || activeCollection) && (
                      <Dropdown
                        className="collection-name-filter"
                        aria-label="Filter by collection"
                        value={activeCollection ? `name:${activeCollection}` : 'all'}
                        onChange={(event) =>
                          updateFilters({ collection: event.target.value.slice(5) })
                        }
                      >
                        <option value="all">All collections</option>
                        {activeCollection && !collectionAvailable && (
                          <option value={`name:${activeCollection}`}>{activeCollection}</option>
                        )}
                        {organization.collections.map(([key, label]) => (
                          <option key={key} value={`name:${key}`}>
                            {label}
                          </option>
                        ))}
                      </Dropdown>
                    )}
                    {(organization.tags.length > 0 || activeTag) && (
                      <Dropdown
                        className="collection-tag-filter"
                        aria-label="Filter by tag"
                        value={activeTag ? `name:${activeTag}` : 'all'}
                        onChange={(event) => updateFilters({ tag: event.target.value.slice(5) })}
                      >
                        <option value="all">All tags</option>
                        {activeTag && !tagAvailable && (
                          <option value={`name:${activeTag}`}>{activeTag}</option>
                        )}
                        {organization.tags.map(([key, label]) => (
                          <option key={key} value={`name:${key}`}>
                            {label}
                          </option>
                        ))}
                      </Dropdown>
                    )}
                    {(watchedFolders.ids.size > 0 || filters.newChapters) && (
                      <label className="smart-collection-new-chapters">
                        <input
                          type="checkbox"
                          checked={filters.newChapters}
                          onChange={(event) => updateFilters({ newChapters: event.target.checked })}
                        />
                        Titles with new chapters
                      </label>
                    )}
                  </div>
                  <SmartCollections
                    collections={smartCollections}
                    active={smartCollection}
                    filters={{ ...filters, tag: activeTag, collection: activeCollection }}
                    select={(collection) => {
                      setSmartCollectionId(collection?.id);
                      setFilters(collection?.filters ?? defaultLibraryFilters);
                    }}
                  />
                </div>
              </div>
            )}
            <div className="shelf-toolbar">
              {collectionOnly ? (
                <div className="shelf-selection">
                  <p className="subtle" role="status">
                    {visibleLibrary.length} {visibleLibrary.length === 1 ? 'title' : 'titles'}
                  </p>
                  <button
                    type="button"
                    className={selecting ? 'btn close-btn' : 'btn secondary'}
                    aria-pressed={selecting}
                    onClick={() => {
                      setSelecting(!selecting);
                      setSelection(new Set());
                    }}
                  >
                    {selecting ? 'Done selecting' : 'Select titles'}
                  </button>
                </div>
              ) : (
                <div className="collection-heading">
                  <h2>
                    <Link to={libraryPath} className="collection-link">
                      Collection <span>{library.length}</span> <ArrowRight aria-hidden="true" />
                    </Link>
                  </h2>
                </div>
              )}
              {(library.length > 1 || collectionOnly) && (
                <div className="shelf-actions">
                  {collectionOnly && (
                    <button
                      type="button"
                      className="btn secondary open-reading-queue-btn"
                      onClick={() => setQueueOpen(true)}
                    >
                      Reading queue
                    </button>
                  )}
                  {collectionOnly && <NewChapters />}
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
                        <option value="title">Title A–Z</option>
                        <option value="added">Newest added</option>
                        <option value="progress">Most completed</option>
                      </Dropdown>
                    </label>
                  )}
                </div>
              )}
            </div>
            {collectionOnly && selecting && (
              <div className="bulk-library-toolbar">
                <div className="selection-actions">
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={!visibleLibrary.length}
                    onClick={() =>
                      setSelection(
                        (previous) => new Set([...previous, ...visibleLibrary.map(({ id }) => id)]),
                      )
                    }
                  >
                    Select visible
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={!selectedTitles.length}
                    onClick={() => setSelection(new Set())}
                  >
                    Clear selection
                  </button>
                </div>
                <div className="selection-summary">
                  <p role="status">{selectedTitles.length} selected</p>
                  <button
                    type="button"
                    className="btn blue"
                    disabled={!selectedTitles.length}
                    onClick={() => setBulkOpen(true)}
                  >
                    Edit selected
                  </button>
                </div>
              </div>
            )}
            {visibleLibrary.length === 0 && (
              <div className="empty-shelf">
                <p>No titles match your filters.</p>
              </div>
            )}
            <div className="manga-grid">
              {visibleLibrary.map((m) => {
                const openManga = () => openTitle(m);
                const labels = organization.byTitle.get(m.id);
                const tagLine = labels?.tags.join(' · ');

                return (
                  <article className="manga-card" key={m.id}>
                    {selecting && (
                      <label className="manga-card-selection">
                        <input
                          type="checkbox"
                          aria-label={`Select ${m.title}`}
                          checked={selection.has(m.id)}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            setSelection((previous) => {
                              const next = new Set(previous);
                              if (checked) next.add(m.id);
                              else next.delete(m.id);
                              return next;
                            });
                          }}
                        />
                      </label>
                    )}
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
                          {tagLine && (
                            <p className="manga-card-tags" title={tagLine}>
                              {tagLine}
                            </p>
                          )}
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
                            className="btn manga-info-btn"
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
                          onOrganize={() => setOrganizing(m)}
                          onEdit={() => setEditing(m)}
                          queued={queue.includes(m.id)}
                          onQueue={() => {
                            try {
                              toggleQueuedTitle(m.id);
                            } catch (err) {
                              notify(errorMessage(err));
                            }
                          }}
                          watching={watchedFolders.ids.has(m.id)}
                          onWatch={
                            canWatchFolder(m) && (!needs.has(m.id) || watchedFolders.ids.has(m.id))
                              ? () =>
                                  void watchedFolders
                                    .toggle(m)
                                    .catch((err) => notify(errorMessage(err)))
                              : undefined
                          }
                          onRefreshFolder={
                            m.localPath || m.handle ? () => void reindexFolder(m) : undefined
                          }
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

        {collectionOnly ? (
          library.length === 0 && (
            <div className="empty-shelf">
              <p>Your library is empty.</p>
              <Link className="btn secondary empty-library-home-btn" to="/">
                Go home to add manga
              </Link>
            </div>
          )
        ) : (
          <footer className="library-footer">
            <span>By Vivek Kr. Poddar · v{APP_VERSION}</span>
            <span>A quieter way to read.</span>
          </footer>
        )}
      </main>
      <Modal
        open={collectionHelpOpen}
        onClose={() => setCollectionHelpOpen(false)}
        restoreFocusRef={collectionHelpBtnRef}
        className="collection-help-modal"
        title="Smart collections & filters"
        description="Narrow your library or save reusable filter views without changing your folders."
      >
        <div className="collection-help-sections">
          <section className="collection-help-section">
            <h3>Save smart collection</h3>
            <ul>
              <li>
                Open <strong>Filters</strong> to save a view. Combine search text and reading status
                with a collection, tag, or <strong>Titles with new chapters</strong>, then select{' '}
                <strong>Save smart collection</strong> to name and keep that view.
              </li>
              <li>
                Saved views appear in the <strong>Smart collections</strong> menu and update
                automatically as titles and chapters change.
              </li>
              <li>
                Pick a saved view to apply its filters right away, then use{' '}
                <strong>Edit smart collection</strong> to rename or delete it, or{' '}
                <strong>Save as new</strong> to branch a separate copy.
              </li>
            </ul>
          </section>
          <section className="collection-help-section">
            <h3>Filters</h3>
            <ul>
              <li>
                <strong>Search titles</strong> matches words in a series title as you type.
              </li>
              <li>
                <strong>Reading status</strong> narrows by reading state: <em>All titles</em>,{' '}
                <em>Unread</em>, <em>Has unread chapters</em>, <em>In progress</em>,{' '}
                <em>Completed</em>, or <em>Bookmarked</em>.
              </li>
              <li>
                <strong>Collections &amp; tags</strong> appear once you assign them from a
                title&rsquo;s menu and can be combined with any status filter.
              </li>
              <li>
                <strong>Titles with new chapters</strong> filters the shelf to titles with updates
                in watched folders. Use <strong>New chapters</strong> to open individual chapters,
                dismiss updates, or check for more.
              </li>
            </ul>
          </section>
        </div>
        <div className="button-row">
          <button type="button" className="btn" onClick={() => setCollectionHelpOpen(false)}>
            Got it
          </button>
        </div>
      </Modal>
      <SupportedDialog open={supported} onClose={() => setSupported(false)} />
      {organizing && <OrganizeTitle manga={organizing} close={() => setOrganizing(undefined)} />}
      {editing && <EditManga manga={editing} close={() => setEditing(undefined)} />}
      {queueOpen && <ReadingQueue close={() => setQueueOpen(false)} openTitle={openTitle} />}
      {bulkOpen && (
        <BulkLibraryActions
          selected={selectedTitles}
          close={() => setBulkOpen(false)}
          complete={(succeeded) => {
            setSelection(
              new Set(selectedTitles.map(({ id }) => id).filter((id) => !succeeded.includes(id))),
            );
            if (succeeded.length === selectedTitles.length) {
              setBulkOpen(false);
              setSelecting(false);
              notify(`Updated ${succeeded.length} titles.`);
            }
            if (succeeded.length) void refresh().catch((err) => notify(errorMessage(err)));
          }}
        />
      )}
      <Modal
        open={!!removeId}
        onClose={() => setRemoveId(undefined)}
        title="Remove this title?"
        className="confirm-modal destructive-confirm"
        description="Only this title’s saved metadata, cover, bookmarks, and reading progress will be removed. Your original files stay untouched."
      >
        <div className="button-row">
          <button
            className="btn delete confirm-remove-manga-btn"
            onClick={() => void remove().catch((e) => notify(errorMessage(e)))}
          >
            <Trash2 /> Remove title
          </button>
          <button
            className="btn delete cancel-remove-manga-btn"
            onClick={() => setRemoveId(undefined)}
          >
            Cancel
          </button>
        </div>
      </Modal>
    </>
  );
}
