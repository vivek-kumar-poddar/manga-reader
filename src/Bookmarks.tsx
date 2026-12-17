import { subscribeStorageSync, isLocalProgressSave } from './sync';
import { PageBack } from './app-tsx/PageBack';
import { WebHeader } from './app-tsx/WebHeader';
import { observeThumbnailVisibility } from './observeThumbnail';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, BookMarked, ChevronLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { useApp } from './app-tsx';
import Dropdown from './Dropdown';
import SearchField from './SearchField';
import { Modal } from './ImportDialogs';
import {
  getBookmarkedMangaIds,
  removeBookmark,
  setBookmarkNote,
  getMangaForBookmarks,
  getCover,
  fileFor,
  access,
  errorMessage,
  type Manga,
  type Page,
  type Position,
} from './data';
import { libraryPath, mangaPath } from './paths';
import { APP_VERSION } from './updates';
import { desktopAPI, type BookmarkCardDto } from './tauriBridge';
import { BOOKMARK_NOTE_LIMIT } from './model';

type Mark = {
  manga: Manga;
  chapter: number;
  position: Position;
  pagePath?: string;
  localPath?: string;
  chapterName?: string;
  targetPage?: Page;
};

function cardToMark(card: BookmarkCardDto): Mark {
  const manga: Manga = {
    id: card.mangaId,
    title: card.mangaTitle,
    slug: card.mangaSlug,
    localPath: card.localPath,
    updatedAt: card.updatedAt,
    addedAt: card.timestamp,
    chapters: [],
    cover: undefined,
  } as unknown as Manga;
  const position: Position = {
    page: card.page,
    fraction: card.fraction,
    path: card.pagePath,
    mangaBookmark: card.mangaBookmark || undefined,
    timestamp: card.timestamp,
    note: card.note ?? undefined,
  };
  return {
    manga,
    chapter: card.chapterIdx,
    position,
    pagePath: card.pagePath,
    localPath: card.localPath,
    chapterName: card.chapterName,
  };
}
type BookmarkTab = 'all' | 'manga' | 'individual';
type BookmarkSort = 'newest' | 'oldest' | 'title-asc' | 'title-desc' | 'chapter';
const bookmarkCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});
const key = (b: Mark) =>
  b.manga.id +
  '/' +
  b.chapter +
  '/' +
  (b.position.mangaBookmark ? 'manga' : b.position.path || b.position.page);
const getChapterName = (mark: Mark): string =>
  mark.chapterName ?? mark.manga.chapters[mark.chapter]?.name ?? '';
function Thumbnail({ mark }: { mark: Mark }) {
  const host = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState('');
  useEffect(() => {
    let generation = 0;
    let currentUrl = '';
    if (!host.current) return;
    const releaseUrl = () => {
      if (currentUrl.startsWith('blob:')) URL.revokeObjectURL(currentUrl);
      currentUrl = '';
    };
    const unobserve = observeThumbnailVisibility(host.current, (visible) => {
      const request = ++generation;
      if (!visible) {
        releaseUrl();
        setUrl('');
        return;
      }
      void (async () => {
        if (desktopAPI.isDesktop) {
          const lp = mark.localPath ?? mark.manga.localPath;
          const pp =
            mark.pagePath ?? mark.manga.chapters[mark.chapter]?.pages?.[mark.position.page]?.path;
          const shouldLoadPage = Boolean(pp && !mark.position.mangaBookmark);
          if (shouldLoadPage && desktopAPI.getPageImageUrl && lp && pp) {
            currentUrl = desktopAPI.getPageImageUrl({
              mangaId: mark.manga.id,
              pagePath: pp,
              version: mark.manga.updatedAt,
              transform: 'bookmark',
              localPath: lp,
            });
            setUrl(currentUrl);
            return;
          } else if (desktopAPI.getCoverImageUrl) {
            currentUrl = desktopAPI.getCoverImageUrl(mark.manga.id, mark.manga.updatedAt, 768);
            setUrl(currentUrl);
            return;
          }
        }

        let blob: Blob | undefined;
        const page =
          mark.targetPage ?? mark.manga.chapters[mark.chapter]?.pages?.[mark.position.page];
        const shouldLoadPage = Boolean(page && !mark.position.mangaBookmark);
        try {
          if (shouldLoadPage && page && (await access(mark.manga))) {
            blob = await fileFor(mark.manga, page);
          }
        } catch {
          /* A saved cover remains available without folder permission. */
        }
        if (request === generation && !blob) {
          blob = mark.manga.cover ?? (await getCover(mark.manga.id).catch(() => undefined));
        }
        if (request === generation && blob) {
          currentUrl = URL.createObjectURL(blob);
          setUrl(currentUrl);
        }
      })();
    });
    return () => {
      generation++;
      unobserve();
      releaseUrl();
    };
  }, [mark]);
  return (
    <div className="bookmark-thumbnail" ref={host}>
      {url ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() =>
            setUrl((prev) => {
              if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
              return '';
            })
          }
        />
      ) : (
        <BookOpen size={30} />
      )}
    </div>
  );
}
export function BookmarkShelf({
  carousel = false,
  onCountChange,
}: {
  carousel?: boolean;
  onCountChange?: (count: number) => void;
}) {
  const { library, notify, settings } = useApp();
  const [marks, setMarks] = useState<Mark[]>([]);
  const [nativeCounts, setNativeCounts] = useState<{ all: number; manga: number }>();
  const [hasMore, setHasMore] = useState(false);
  const [hasPrevious, setHasPrevious] = useState(false);
  const changePage = useRef<(direction: number) => void>(() => {});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState('');
  const [confirmMark, setConfirmMark] = useState<Mark | null>(null);
  const [editNote, setEditNote] = useState<{ mark: Mark; text: string } | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [search, setSearch] = useState('');
  const searchTerm = useDeferredValue(search.trim());
  const [tab, setTab] = useState<BookmarkTab>('all');
  const [sortBy, setSortBy] = useState<BookmarkSort>('newest');
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  const drag = useRef<{ x: number; scroll: number; id: number; moved: boolean } | null>(null);
  const suppress = useRef(false);
  const onCountChangeRef = useRef(onCountChange);

  useEffect(() => {
    onCountChangeRef.current = onCountChange;
  });

  const titleRanks = useMemo(() => {
    if (!desktopAPI.isDesktop || carousel || sortBy === 'newest' || sortBy === 'oldest') {
      return undefined;
    }
    const direction = sortBy === 'title-desc' ? -1 : 1;
    const ordered = [...library].sort(
      (a, b) => direction * bookmarkCollator.compare(a.title, b.title),
    );
    let rank = 0;
    return Object.fromEntries(
      ordered.map((item, index) => {
        if (index > 0 && bookmarkCollator.compare(item.title, ordered[index - 1].title) !== 0) {
          rank++;
        }
        return [item.id, rank];
      }),
    );
  }, [carousel, library, sortBy]);

  useEffect(() => {
    const query = desktopAPI.getBookmarkCards;
    if (!desktopAPI.isDesktop || !query) return;
    const pageSize = 48;
    const sort = carousel ? 'newest' : sortBy;
    let live = true;
    let generation = 0;
    let offset = 0;
    let total = 0;
    let pending = false;

    const loadBookmarks = (nextOffset: number, direction = 0) => {
      const current = ++generation;
      pending = true;
      if (direction === 0) setLoading(true);
      void query({
        tab: carousel ? 'all' : tab,
        sort,
        titleRanks,
        search: carousel ? undefined : searchTerm,
        limit: pageSize,
        offset: nextOffset,
      })
        .then((result) => {
          if (!live || current !== generation) return;
          total = result.total;
          if (nextOffset > 0 && nextOffset >= total) {
            loadBookmarks(Math.floor(Math.max(0, total - 1) / pageSize) * pageSize);
            return;
          }
          offset = nextOffset;
          setHasPrevious(offset > 0);
          setHasMore(offset + result.cards.length < total);
          if (result.allCount !== undefined && result.mangaCount !== undefined) {
            setNativeCounts({ all: result.allCount, manga: result.mangaCount });
          }
          const names = new Map(library.map(({ id, title }) => [id, title]));
          setMarks(
            result.cards.map((card) =>
              cardToMark({
                ...card,
                mangaTitle: names.get(card.mangaId) ?? card.mangaTitle,
              }),
            ),
          );
          onCountChangeRef.current?.(result.allCount ?? result.total);
          setError('');
          if (carousel && direction !== 0) {
            requestAnimationFrame(() => {
              if (!live || current !== generation || !track.current) return;
              track.current.scrollLeft = direction < 0 ? track.current.scrollWidth : 0;
            });
          }
        })
        .catch((error: unknown) => {
          if (!live || current !== generation) return;
          setError(errorMessage(error));
          onCountChangeRef.current?.(0);
        })
        .finally(() => {
          if (!live || current !== generation) return;
          pending = false;
          setLoading(false);
        });
    };

    changePage.current = (direction) => {
      const next = offset + direction * pageSize;
      if (pending || next < 0 || next >= total) return;
      loadBookmarks(next, direction);
    };
    loadBookmarks(0);

    const unsubscribe = subscribeStorageSync((data) => {
      if (!isLocalProgressSave(data)) loadBookmarks(offset);
    });
    return () => {
      live = false;
      changePage.current = () => {};
      unsubscribe();
    };
  }, [carousel, library, searchTerm, sortBy, tab, titleRanks]);

  useEffect(() => {
    if (desktopAPI.isDesktop) return;
    let live = true;
    let loadGen = 0;
    function loadBookmarks() {
      const currentGen = ++loadGen;
      setLoading(true);
      void (async () => {
        const ids = await getBookmarkedMangaIds();
        const result: Mark[] = [];
        for (const item of library) {
          if (!live || currentGen !== loadGen) return;
          if (!ids.has(item.id)) continue;
          const manga = await getMangaForBookmarks(item.id);
          if (!manga) continue;
          const slimManga = {
            id: manga.id,
            title: item.title,
            slug: manga.slug,
            localPath: manga.localPath,
            lastChapter: manga.lastChapter,
            addedAt: manga.addedAt,
            updatedAt: manga.updatedAt,
            revision: manga.revision,
            sort: manga.sort,
            handle: manga.handle,
            chapters: [],
          } as unknown as Manga;
          for (let i = 0; i < manga.chapters.length; i++) {
            const ch = manga.chapters[i];
            for (const position of ch.bookmarks || []) {
              result.push({
                manga: slimManga,
                chapter: i,
                position,
                chapterName: ch.name,
                targetPage: position.mangaBookmark ? undefined : ch.pages?.[position.page],
              });
            }
          }
        }
        if (live && currentGen === loadGen) {
          setMarks(result);
          onCountChangeRef.current?.(result.length);
          setError('');
        }
      })()
        .catch((e) => {
          if (live && currentGen === loadGen) {
            setError(errorMessage(e));
            onCountChangeRef.current?.(0);
          }
        })
        .finally(() => {
          if (live && currentGen === loadGen) setLoading(false);
        });
    }
    loadBookmarks();

    const unsubscribe = subscribeStorageSync((data) => {
      if (isLocalProgressSave(data)) return;
      loadBookmarks();
    });
    return () => {
      live = false;
      unsubscribe();
    };
  }, [library]);

  const mangaMarks = marks.filter((m) => Boolean(m.position.mangaBookmark));
  const individualMarks = marks.filter((m) => !m.position.mangaBookmark);

  function getSortedMarks(items: Mark[], sort: BookmarkSort): Mark[] {
    const list = [...items];
    switch (sort) {
      case 'newest':
        return list.sort((a, b) => {
          const timeA = a.position.timestamp || a.manga.updatedAt || a.manga.addedAt || 0;
          const timeB = b.position.timestamp || b.manga.updatedAt || b.manga.addedAt || 0;
          return timeB - timeA;
        });
      case 'oldest':
        return list.sort((a, b) => {
          const timeA = a.position.timestamp || a.manga.addedAt || a.manga.updatedAt || 0;
          const timeB = b.position.timestamp || b.manga.addedAt || b.manga.updatedAt || 0;
          return timeA - timeB;
        });
      case 'title-asc':
      case 'title-desc':
      case 'chapter':
        return list.sort((a, b) => {
          const cmp = bookmarkCollator.compare(a.manga.title, b.manga.title);
          if (cmp !== 0) return sort === 'title-desc' ? -cmp : cmp;
          return a.chapter - b.chapter || a.position.page - b.position.page;
        });
      default:
        return list;
    }
  }

  const native = desktopAPI.isDesktop && !!desktopAPI.getBookmarkCards;
  const activeMarks =
    native || tab === 'all' ? marks : tab === 'manga' ? mangaMarks : individualMarks;
  const matchingMarks =
    native || !searchTerm
      ? activeMarks
      : activeMarks.filter((mark) =>
          [mark.manga.title, getChapterName(mark), mark.position.note].some((text) =>
            text?.toLowerCase().includes(searchTerm.toLowerCase()),
          ),
        );
  const displayMarks = native
    ? matchingMarks
    : getSortedMarks(matchingMarks, carousel ? 'newest' : sortBy);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const update = () =>
      setEdges({
        start: el.scrollLeft <= 1,
        end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
      });
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const amount = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1);
      if (
        (amount > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1) ||
        (amount < 0 && el.scrollLeft > 1)
      ) {
        e.preventDefault();
        el.scrollLeft += amount;
      }
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(el);
    el.addEventListener('scroll', update, { passive: true });
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      resize.disconnect();
      el.removeEventListener('scroll', update);
      el.removeEventListener('wheel', wheel);
    };
  }, [carousel, loading, marks]);

  async function remove(mark: Mark) {
    const id = key(mark);
    setRemoving(id);
    try {
      await removeBookmark(mark.manga.id, getChapterName(mark), mark.position);
      setMarks((items) => {
        const next = items.filter((b) => key(b) !== id);
        if (!native) onCountChangeRef.current?.(next.length);
        return next;
      });
      notify('Bookmark removed.');
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      setRemoving('');
    }
  }

  const move = (direction: number) => {
    if ((direction > 0 && edges.end && hasMore) || (direction < 0 && edges.start && hasPrevious)) {
      changePage.current(direction);
      return;
    }
    const el = track.current;
    if (el)
      el.scrollBy({
        left: direction * Math.max(180, el.clientWidth * 0.8),
        behavior:
          settings.reduced || matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'instant'
            : 'smooth',
      });
  };

  async function saveNote() {
    if (!editNote || savingNote) return;
    setSavingNote(true);
    try {
      const { mark, text } = editNote;
      await setBookmarkNote(mark.manga.id, getChapterName(mark), {
        ...mark.position,
        note: text.trim() || undefined,
      });
      setEditNote(null);
    } catch (err) {
      notify(errorMessage(err));
    } finally {
      setSavingNote(false);
    }
  }

  if (loading && (carousel || (!nativeCounts && marks.length === 0)))
    return carousel ? null : (
      <div className="empty-shelf">
        <p className="subtle">Loading bookmarks…</p>
      </div>
    );
  if (error) return <p role="alert">{error}</p>;
  if (!marks.length && (carousel || (nativeCounts?.all ?? 0) === 0))
    return carousel ? null : (
      <div className="empty-shelf">
        <BookMarked size={28} />
        <p>No bookmarks yet.</p>
        <span>Bookmark a manga from your shelf or a page while reading to keep it here.</span>
        <Link className="btn secondary no-bookmark-browse-btn" to="/">
          Browse your library
        </Link>
      </div>
    );

  const cards = displayMarks.map((mark) => {
    const isMangaBookmark = Boolean(mark.position.mangaBookmark);
    return (
      <article className="bookmark-card" key={key(mark)}>
        <Link
          className="bookmark-open"
          draggable={false}
          to={
            mangaPath(mark.manga, mark.chapter) +
            '?' +
            new URLSearchParams({
              page: String(mark.position.page + 1),
              offset: String(mark.position.fraction),
            })
          }
        >
          <Thumbnail mark={mark} />
          <div className="bookmark-caption">
            <h3 title={mark.manga.title}>{mark.manga.title}</h3>
            <div className="bookmark-caption-bottom">
              {isMangaBookmark ? (
                <span className="bookmark-page-number">Manga Bookmarked</span>
              ) : (
                <>
                  <p title={getChapterName(mark)}>
                    {getChapterName(mark).replace(
                      /^\s*(?:Chapter\b\.?\s*|(?=\d+(?:\.\d+)?\s*$))/i,
                      'Ch. ',
                    )}
                  </p>
                  <span className="bookmark-page-number">Pg. {mark.position.page + 1}</span>
                </>
              )}
            </div>
            {!carousel && mark.position.note && (
              <p className="bookmark-note">{mark.position.note}</p>
            )}
          </div>
        </Link>
        {!carousel && (
          <button
            type="button"
            className="btn icon bookmark-note-edit"
            aria-label={`Edit bookmark note for ${mark.manga.title}`}
            title={mark.position.note ? 'Edit note' : 'Add note'}
            onClick={() => setEditNote({ mark, text: mark.position.note ?? '' })}
          >
            <Pencil size={16} />
          </button>
        )}
        <button
          className="btn delete icon bookmark-remove"
          disabled={removing === key(mark)}
          aria-label={
            isMangaBookmark
              ? 'Remove bookmark: ' + mark.manga.title + ' (Manga Bookmarked)'
              : 'Remove bookmark: ' +
                mark.manga.title +
                ', ' +
                getChapterName(mark) +
                ', page ' +
                (mark.position.page + 1)
          }
          title="Remove bookmark"
          onClick={() => {
            if (settings.confirmDelete) {
              setConfirmMark(mark);
            } else {
              void remove(mark);
            }
          }}
        >
          <Trash2 size={16} />
        </button>
      </article>
    );
  });

  const modal = (
    <Modal
      open={!!confirmMark}
      onClose={() => setConfirmMark(null)}
      title="Remove this bookmark?"
      className="confirm-modal destructive-confirm"
      description={
        confirmMark?.position.mangaBookmark
          ? `Remove manga bookmark for “${confirmMark.manga.title}”?`
          : `Remove bookmark for “${confirmMark?.manga.title}” (${confirmMark ? getChapterName(confirmMark) : ''}, Page ${(confirmMark?.position.page ?? 0) + 1})?`
      }
    >
      <div className="button-row">
        <button
          className="btn delete confirm-remove-bookmark-btn"
          onClick={() => {
            if (confirmMark) {
              const target = confirmMark;
              setConfirmMark(null);
              void remove(target);
            }
          }}
        >
          <Trash2 /> Remove bookmark
        </button>
        <button
          className="btn delete cancel-remove-bookmark-btn"
          onClick={() => setConfirmMark(null)}
        >
          Cancel
        </button>
      </div>
    </Modal>
  );

  if (carousel) {
    return (
      <>
        <section className="bookmark-section" aria-label="Saved bookmarks">
          <div className="bookmark-section-heading">
            <h2>Your bookmarks</h2>
            <div className="bookmark-navigation">
              <Link
                to="/bookmarks"
                state={{ backToPreviousPage: true }}
                className="btn view-all-bookmarks-btn"
              >
                View all
              </Link>
              <button
                className="btn icon previous-next-bookmark-btn"
                aria-label="Previous bookmarks"
                disabled={edges.start && !hasPrevious}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                className="btn icon previous-next-bookmark-btn"
                aria-label="Next bookmarks"
                disabled={edges.end && !hasMore}
                onClick={() => move(1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
          <div
            className="bookmark-track"
            ref={track}
            tabIndex={0}
            aria-label="Bookmarks carousel"
            onKeyDown={(e) => {
              if (
                e.target === e.currentTarget &&
                (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
              ) {
                e.preventDefault();
                move(e.key === 'ArrowLeft' ? -1 : 1);
              }
            }}
            onPointerDown={(e) => {
              suppress.current = false;
              if (
                e.pointerType === 'mouse' &&
                e.button === 0 &&
                !(e.target as Element).closest('button')
              )
                drag.current = {
                  x: e.clientX,
                  scroll: e.currentTarget.scrollLeft,
                  id: e.pointerId,
                  moved: false,
                };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const distance = e.clientX - d.x;
              if (!d.moved && Math.abs(distance) > 5) {
                d.moved = true;
                e.currentTarget.setPointerCapture(d.id);
              }
              if (d.moved) {
                e.currentTarget.scrollLeft = d.scroll - distance;
                suppress.current = true;
              }
            }}
            onPointerLeave={() => {
              if (!drag.current?.moved) drag.current = null;
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
              suppress.current = false;
            }}
            onClickCapture={(e) => {
              if (suppress.current) {
                e.preventDefault();
                e.stopPropagation();
                suppress.current = false;
              }
            }}
            onDragStart={(e) => e.preventDefault()}
          >
            {cards}
          </div>
        </section>
        {modal}
      </>
    );
  }

  return (
    <>
      <section className="bookmarks-page-content" aria-label="Saved bookmarks" aria-busy={loading}>
        <div className="bookmarks-toolbar">
          <div className="bookmark-tabs" role="tablist" aria-label="Bookmark sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'all'}
              className="btn bookmark-tab-button"
              onClick={() => setTab('all')}
            >
              <span>All</span>
              <span className="bookmark-tab-count">{nativeCounts?.all ?? marks.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'manga'}
              className="btn bookmark-tab-button"
              onClick={() => setTab('manga')}
            >
              <span>Manga</span>
              <span className="bookmark-tab-count">{nativeCounts?.manga ?? mangaMarks.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'individual'}
              className="btn bookmark-tab-button"
              onClick={() => setTab('individual')}
            >
              <span>Manga Chapters</span>
              <span className="bookmark-tab-count">
                {nativeCounts ? nativeCounts.all - nativeCounts.manga : individualMarks.length}
              </span>
            </button>
          </div>
          <SearchField
            className="bookmark-search"
            aria-label="Search bookmarks"
            placeholder="Search bookmarks"
            maxLength={BOOKMARK_NOTE_LIMIT}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
          {activeMarks.length > 0 && (
            <label className="shelf-sort bookmark-sort">
              <Dropdown
                className="bookmark-sort-select"
                aria-label="Sort bookmarks"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as BookmarkSort)}
              >
                <option value="newest">Newest added</option>
                <option value="oldest">Oldest added</option>
                <option value="title-asc">Title A–Z</option>
                <option value="title-desc">Title Z–A</option>
                <option value="chapter">Chapter / Page</option>
              </Dropdown>
            </label>
          )}
        </div>

        {loading ? (
          <p className="subtle" role="status">
            Loading bookmarks…
          </p>
        ) : matchingMarks.length === 0 && searchTerm ? (
          <div className="empty-shelf">
            <p>No bookmarks match your search.</p>
            <button className="btn secondary no-bookmark-browse-btn" onClick={() => setSearch('')}>
              Clear search
            </button>
          </div>
        ) : activeMarks.length === 0 ? (
          <div className="empty-shelf">
            <BookMarked size={28} />
            <p>
              {tab === 'all'
                ? 'No bookmarks yet.'
                : tab === 'manga'
                  ? 'No manga bookmarks yet.'
                  : 'No chapter bookmarks yet.'}
            </p>
            <span>
              {tab === 'all'
                ? 'Click the bookmark icon on any manga card on your shelf, or bookmark pages while reading.'
                : tab === 'manga'
                  ? 'Click the bookmark icon on any manga card on your shelf to bookmark the title.'
                  : 'Bookmark pages while reading in the reader to keep them here.'}
            </span>
            <Link className="btn secondary no-bookmark-browse-btn" to={libraryPath}>
              Browse your library
            </Link>
          </div>
        ) : (
          <>
            <div className="bookmark-grid">{cards}</div>
            {(hasMore || hasPrevious) && (
              <div className="bookmark-navigation">
                <button
                  className="btn secondary"
                  disabled={!hasPrevious}
                  onClick={() => changePage.current(-1)}
                >
                  Previous bookmarks
                </button>
                <button
                  className="btn secondary"
                  disabled={!hasMore}
                  onClick={() => changePage.current(1)}
                >
                  Next bookmarks
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {modal}
      <Modal
        open={Boolean(editNote)}
        title="Bookmark note"
        onClose={() => {
          if (!savingNote) setEditNote(null);
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void saveNote();
          }}
        >
          <textarea
            className="bookmark-note-input"
            aria-label="Bookmark note"
            rows={5}
            maxLength={BOOKMARK_NOTE_LIMIT}
            placeholder="Add a note about this bookmark"
            value={editNote?.text ?? ''}
            disabled={savingNote}
            onChange={(event) => setEditNote(editNote && { ...editNote, text: event.target.value })}
          />
          <div className="button-row">
            <button type="submit" className="btn blue save-bookmark-note-btn" disabled={savingNote}>
              Save note
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export default function BookmarksPage() {
  const { openSettings } = useApp();
  const [bookmarkCount, setBookmarkCount] = useState<number | null>(null);

  const hasBookmarks = bookmarkCount !== null && bookmarkCount > 0;

  return (
    <>
      <WebHeader page="bookmarks" onOpenSettings={openSettings} />
      <main className={`library-main ${!hasBookmarks ? 'bookmarks-empty' : ''}`}>
        <div className="page-heading">
          <div>
            <h1>Your bookmarks</h1>
            <span className="subtle">Saved manga and reading positions</span>
          </div>
          <PageBack />
        </div>
        <BookmarkShelf onCountChange={setBookmarkCount} />
        <footer className="library-footer">
          <span>By Vivek Kr. Poddar · v{APP_VERSION}</span>
          <Link className="bookmark-not-found-library-link" to={libraryPath}>
            Back to your library
          </Link>
        </footer>
      </main>
    </>
  );
}
