import { subscribeStorageSync, isLocalProgressSave } from './sync';
import { WebHeader } from './app-tsx/WebHeader';
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { FolderSync } from 'lucide-react';
import { Cover, useApp } from './app-tsx';
import Dropdown from './Dropdown';
import SearchField from './SearchField';
import { getManga, errorMessage, access, type Manga } from './data';
import { desktopAPI, type MangaDetailsDto } from './tauriBridge';
import { folderSlug, mangaPath } from './paths';
import { chapterLabel, orderedChapterIndices, useTitleEdits } from './titleEdits';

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
  const edits = useTitleEdits(summaryId ?? '');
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

    void load();
    void checkFolderAccess();
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    const unsubscribe = subscribeStorageSync((data) => {
      if (isLocalProgressSave(data)) return;
      if (!data.id || data.id === summaryId) {
        void load();
        void checkFolderAccess();
      }
    });
    return () => {
      live = false;
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
      unsubscribe();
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
    const manifest = manga?.chapters ?? [];
    const entries = orderedChapterIndices(manifest, edits).map((index) => ({
      ...manifest[index],
      name: chapterLabel(manifest[index], edits),
    }));
    if (sort === 'last') entries.reverse();
    if (sort === 'unread') entries.sort((a, b) => Number(a.read) - Number(b.read));
    const query = chapterQuery.trim().toLowerCase();
    if (!query) return entries;
    const number = Number(query);
    return entries.filter((chapter) => {
      if (Number.isFinite(number) && chapter.index + 1 === number) return true;
      const match = chapter.name.toLowerCase().match(/\d+(?:\.\d+)?/g);
      const numTokens: string[] = match ? Array.from(match) : [];
      return numTokens.includes(query) || chapter.name.toLowerCase().includes(query);
    });
  }, [manga, sort, chapterQuery, edits]);

  const current = manga?.chapters[manga.lastChapter];
  const hasProgress = current?.currentPage !== undefined;
  const startIndex =
    manga && !hasProgress ? orderedChapterIndices(manga.chapters, edits)[0] : undefined;

  return (
    <>
      <WebHeader page="manga-details" manga={summary} onOpenSettings={openSettings} />
      <main className="manga-details">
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
                <h1>{edits.title ?? manga.title}</h1>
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
                          nav(mangaPath(manga, startIndex));
                        }
                      }
                      return;
                    }
                    nav(mangaPath(manga, startIndex));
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
                  <SearchField
                    className="chapter-number-search-input"
                    inputMode="numeric"
                    aria-label="Search by chapter number"
                    placeholder="Chapter number"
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
