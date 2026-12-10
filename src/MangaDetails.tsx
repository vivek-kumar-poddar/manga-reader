import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { BookOpen, BookMarked, Home, Search, Settings, FolderSync } from 'lucide-react';
import { Cover, IconButton, ThemeButton, useApp } from './app-tsx';
import Dropdown from './Dropdown';
import { getManga, errorMessage, syncChannel, access, type Manga } from './data';
import { desktopAPI, type MangaDetailsDto } from './tauriBridge';
import { folderSlug, mangaPath } from './paths';

type ChapterSort = 'first' | 'last' | 'unread';

function toDetailsDto(m: Manga): MangaDetailsDto {
  let totalPages = 0;
  const chapters = m.chapters.map((chapter, index) => {
    totalPages += chapter.pages.length;
    return {
      id: chapter.id,
      name: chapter.name,
      index,
      pageCount: chapter.pages.length,
      read: chapter.read,
      currentPage: chapter.position?.page,
    };
  });
  return {
    id: m.id,
    slug: m.slug,
    title: m.title,
    localPath: m.localPath,
    lastChapter: m.lastChapter,
    addedAt: m.addedAt,
    updatedAt: m.updatedAt,
    revision: m.revision,
    sort: m.sort,
    totalPages,
    chapters,
  };
}

export default function MangaDetails() {
  const { slug } = useParams();
  const nav = useNavigate();
  const { library, openSettings, relink, notify } = useApp();
  const summary = library.find((entry) => (entry.slug || folderSlug(entry.title)) === slug);
  const summaryId = summary?.id;
  const [manga, setManga] = useState<MangaDetailsDto>();
  const [relinkModel, setRelinkModel] = useState<Manga>();
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState('');
  const [sort, setSort] = useState<ChapterSort>('first');
  const [chapterQuery, setChapterQuery] = useState('');
  const [retry, setRetry] = useState(0);
  const [needsRelink, setNeedsRelink] = useState(false);
  const mangaRef = useRef(manga);
  mangaRef.current = manga;
  const summaryRef = useRef(summary);
  summaryRef.current = summary;

  const checkFolderAccess = useCallback(async (target?: Pick<Manga, 'id' | 'localPath'>) => {
    const item = target || mangaRef.current || summaryRef.current;
    if (!item) return;
    try {
      const allowed = await access(item);
      setNeedsRelink(!allowed);
    } catch {
      setNeedsRelink(true);
    }
  }, []);

  useEffect(() => {
    if (slug === 'index.html') {
      nav('/', { replace: true });
    }
  }, [slug, nav]);

  useEffect(() => {
    let live = true;
    let revision = 0;
    if (!summaryId) {
      setManga(undefined);
      setRelinkModel(undefined);
      setLoading(false);
      return;
    }
    setManga(undefined);
    setRelinkModel(undefined);
    setLoading(true);
    const load = async () => {
      const request = ++revision;
      try {
        let details: MangaDetailsDto | undefined;
        let relinkTarget: Manga | undefined;
        if (desktopAPI.isDesktop && desktopAPI.sqliteGetMangaDetails) {
          details = await desktopAPI.sqliteGetMangaDetails(summaryId);
        } else {
          const fullManga = await getManga(summaryId);
          if (fullManga) {
            details = toDetailsDto(fullManga);
            relinkTarget = {
              id: fullManga.id,
              title: fullManga.title,
              slug: fullManga.slug,
              localPath: fullManga.localPath,
              handle: fullManga.handle,
              lastChapter: fullManga.lastChapter,
              addedAt: fullManga.addedAt,
              updatedAt: fullManga.updatedAt,
              chapters: [],
            } as unknown as Manga;
          }
        }
        if (live && request === revision) {
          setManga(details);
          setRelinkModel(relinkTarget);
          setFailure('');
          if (relinkTarget || details) void checkFolderAccess(relinkTarget || details);
        }
      } catch (error) {
        if (live && request === revision) setFailure(errorMessage(error));
      } finally {
        if (live && request === revision) setLoading(false);
      }
    };
    const visible = () => {
      if (!document.hidden) {
        void load();
        void checkFolderAccess();
      }
    };
    const onSync = (e: MessageEvent) => {
      if (e.data?.sameWindow && e.data?.origin === 'progress-save') return;
      if (!e.data?.id || e.data.id === summaryId) {
        void load();
        void checkFolderAccess();
      }
    };
    void load();
    void checkFolderAccess();
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    syncChannel?.addEventListener('message', onSync);
    return () => {
      live = false;
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
      syncChannel?.removeEventListener('message', onSync);
    };
  }, [summaryId, retry, checkFolderAccess]);

  const handleRelink = async () => {
    const target = relinkModel || summary;
    if (!target) return;
    try {
      const ok = await relink(target);
      if (ok) {
        setNeedsRelink(false);
        notify('Folder access restored.');
      }
    } catch (e) {
      notify(errorMessage(e));
    }
  };

  const chapters = useMemo(() => {
    const entries = manga?.chapters.slice() || [];
    if (sort === 'last') entries.reverse();
    if (sort === 'unread')
      entries.sort((a, b) => Number(a.read) - Number(b.read) || a.index - b.index);
    const query = chapterQuery.trim().toLowerCase();
    if (!query) return entries;
    const number = Number(query);
    return entries.filter((chapter) => {
      if (Number.isFinite(number) && chapter.index + 1 === number) return true;
      const match = chapter.name.toLowerCase().match(/\d+(?:\.\d+)?/g);
      const numTokens: string[] = match ? Array.from(match) : [];
      return numTokens.includes(query) || chapter.name.toLowerCase().includes(query);
    });
  }, [manga, sort, chapterQuery]);

  const current = manga?.chapters[manga.lastChapter];
  const hasProgress = current?.currentPage !== undefined;

  return (
    <>
      {!desktopAPI.isDesktop && (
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
                className="btn icon manga-details-home-btn"
                to="/"
                aria-label="Home"
                title="Home"
              >
                <Home size={19} />
              </Link>
              <Link
                className="btn icon manga-details-bookmarks-btn"
                to="/bookmarks"
                aria-label="Bookmarks"
                title="Bookmarks"
              >
                <BookMarked size={19} />
              </Link>
              <ThemeButton />
              <IconButton
                className="manga-details-settings-btn"
                label="Settings"
                onClick={openSettings}
              >
                <Settings size={19} />
              </IconButton>
            </div>
          </header>
        </div>
      )}
      <main className="manga-details">
        <nav className="manga-details-nav" aria-label="Manga navigation">
          <Link to="/" className="btn secondary manga-not-found-library-btn">
            ← Library
          </Link>
        </nav>
        {loading ? (
          <p role="status">Loading manga…</p>
        ) : failure ? (
          <div role="alert">
            {failure}{' '}
            <button
              className="btn secondary manga-details-retry-btn"
              onClick={() => setRetry((n) => n + 1)}
            >
              Retry
            </button>
          </div>
        ) : !manga ? (
          <h1>This title isn’t in your library.</h1>
        ) : (
          <>
            <section className="manga-overview" aria-label="Manga overview">
              <Cover m={manga} size={1024} />
              <div className="manga-overview-info">
                <h1>{manga.title}</h1>
                <dl className="manga-totals">
                  <div>
                    <dt>Total chapters</dt>
                    <dd>{manga.chapters.length}</dd>
                  </div>
                  <div>
                    <dt>Total pages</dt>
                    <dd>{manga.totalPages}</dd>
                  </div>
                </dl>
                {needsRelink && (
                  <div className="relink-banner" role="alert">
                    <FolderSync size={20} className="relink-banner-icon" />
                    <div className="relink-banner-text">
                      <strong>Folder access needed</strong>
                      <p>Re-link folder to continue reading from your saved progress.</p>
                    </div>
                    <button type="button" className="btn primary relink-btn" onClick={handleRelink}>
                      Re-link folder
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="btn blue continue-reading"
                  onClick={async () => {
                    if (needsRelink) {
                      const target = relinkModel || summary;
                      if (target) {
                        const ok = await relink(target);
                        if (ok) {
                          setNeedsRelink(false);
                          nav(mangaPath(manga));
                        }
                      }
                      return;
                    }
                    nav(mangaPath(manga));
                  }}
                >
                  {hasProgress ? (
                    <>
                      Continue from{' '}
                      <span className="text-semibold">Ch. {manga.lastChapter + 1}</span>{' '}
                      <span className="text-semibold">Pg. {current.currentPage! + 1}</span>
                    </>
                  ) : (
                    'Start reading'
                  )}
                </button>
              </div>
            </section>
            <section aria-label="Chapters">
              <div className="chapter-list-heading">
                <form
                  className="chapter-search"
                  role="search"
                  aria-label="Search chapters"
                  onSubmit={(event) => event.preventDefault()}
                >
                  <Search size={18} aria-hidden="true" />
                  <input
                    className="chapter-number-search-input"
                    type="search"
                    inputMode="numeric"
                    aria-label="Search by chapter number"
                    placeholder="Search by chapter number"
                    value={chapterQuery}
                    onChange={(event) => setChapterQuery(event.target.value)}
                  />
                </form>
                <label>
                  Sort chapters
                  <Dropdown
                    className="chapter-sort-select"
                    aria-label="Sort chapters"
                    value={sort}
                    onChange={(event) => setSort(event.target.value as ChapterSort)}
                  >
                    <option value="first">First chapter first</option>
                    <option value="last">Last chapter first</option>
                    <option value="unread">Unread first</option>
                  </Dropdown>
                </label>
              </div>
              {chapters.length === 0 && <p role="status">No chapter found for this number.</p>}
              <div className="chapter-grid">
                {chapters.map((chapter) => (
                  <Link
                    className="chapter-card"
                    key={chapter.name}
                    to={mangaPath(manga, chapter.index)}
                    onClick={async (e) => {
                      if (needsRelink) {
                        e.preventDefault();
                        const target = relinkModel || summary;
                        if (target) {
                          const ok = await relink(target);
                          if (ok) {
                            setNeedsRelink(false);
                            nav(mangaPath(manga, chapter.index));
                          }
                        }
                      }
                    }}
                    aria-current={
                      hasProgress && chapter.index === manga.lastChapter ? 'true' : undefined
                    }
                  >
                    <strong>{chapter.name}</strong>
                    <span>{chapter.pageCount} pages</span>
                    <small>
                      {chapter.read
                        ? 'Completed'
                        : chapter.currentPage !== undefined
                          ? `Reading · Page ${chapter.currentPage + 1}`
                          : 'Not started'}
                    </small>
                  </Link>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </>
  );
}
