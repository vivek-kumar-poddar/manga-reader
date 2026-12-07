import { useEffect, useRef, useState } from 'react';
import { useParams, useLocation } from 'react-router-dom';
import { chapterIndex } from './paths';
import { useApp } from './app-tsx';
import { getManga, errorMessage, syncChannel, type Manga } from './data';
import { desktopAPI } from './tauriBridge';
import { IndexingGate, LoadingGate, NotFoundGate, NoPagesGate, ReaderView } from './reader-tsx';

export default function Reader({
  indexing,
  indexingProgress,
  cancelImport,
}: {
  indexing: boolean;
  indexingProgress: [number, number];
  cancelImport: () => void;
}) {
  const { mangaId, slug, chapterSegment } = useParams();
  const location = useLocation();
  const entrySearch = useRef(location.search);
  if (location.search) {
    entrySearch.current = location.search;
  }
  const { library, notify } = useApp();
  const lookupId =
    mangaId || (desktopAPI.isDesktop ? undefined : library.find((m) => m.slug === slug)?.id);
  const resolvedId = useRef(lookupId);
  const [manga, setManga] = useState<Manga | null>();
  const [initialAllowed, setInitialAllowed] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let live = true;
    let syncGeneration = 0;
    resolvedId.current = lookupId;
    setManga(undefined);
    setInitialAllowed(undefined);

    const query = new URLSearchParams(entrySearch.current);
    const rawChapter = query.get('chapter');
    const rawPage = query.get('page');
    const rawOffset = query.get('offset');
    const parsedChapter = rawChapter !== null ? Number(rawChapter) : undefined;
    const parsedPage = rawPage !== null ? Number(rawPage) : undefined;
    const parsedOffset = rawOffset !== null ? Number(rawOffset) : undefined;

    const loadTask =
      desktopAPI.isDesktop && desktopAPI.sqliteOpenReader
        ? desktopAPI
            .sqliteOpenReader({
              mangaId: lookupId,
              slug: lookupId ? undefined : slug,
              chapterSegment,
              queryChapter:
                parsedChapter !== undefined && Number.isInteger(parsedChapter) && parsedChapter >= 0
                  ? parsedChapter
                  : undefined,
              queryPage:
                parsedPage !== undefined && Number.isInteger(parsedPage) && parsedPage > 0
                  ? parsedPage
                  : undefined,
              queryOffset:
                parsedOffset !== undefined && Number.isFinite(parsedOffset)
                  ? parsedOffset
                  : undefined,
            })
            .then((res) => {
              if (!res) return { m: null as Manga | null, allowed: undefined };
              return { m: res.manga, allowed: res.accessible };
            })
        : getManga(lookupId || '').then((m) => {
            if (m && m.chapters && m.chapters.length > 0) {
              const page = Number(rawPage);
              if (Number.isInteger(page) && page > 0) {
                const ci = chapterIndex(
                  chapterSegment,
                  m.chapters.length,
                  mangaId ? Number(rawChapter ?? m.lastChapter) : m.lastChapter,
                );
                const chapter = m.chapters[ci];
                if (chapter && chapter.pages && chapter.pages.length > 0) {
                  const index = Math.max(0, Math.min(page - 1, chapter.pages.length - 1));
                  chapter.position = {
                    page: index,
                    path: chapter.pages[index]?.path,
                    fraction: Math.max(0, Math.min(1, Number(rawOffset) || 0)),
                  };
                }
              }
            }
            return { m: m || null, allowed: undefined };
          });

    void loadTask
      .then(({ m, allowed }) => {
        if (live && syncGeneration === 0) {
          resolvedId.current = m?.id ?? lookupId;
          setInitialAllowed(allowed);
          setManga(m);
        }
      })
      .catch((e) => {
        if (live && syncGeneration === 0) {
          notify(errorMessage(e));
          setManga(null);
        }
      });

    const onSync = (e: MessageEvent) => {
      if (e.data?.sameWindow && e.data?.type === 'progress') return;
      const targetId = resolvedId.current;
      if (!targetId || (e.data?.id && e.data.id !== targetId)) return;
      const generation = ++syncGeneration;
      void getManga(targetId)
        .then((m) => {
          if (live && generation === syncGeneration && m) setManga(m);
        })
        .catch((error) => {
          if (live && generation === syncGeneration) notify(errorMessage(error));
        });
    };
    syncChannel?.addEventListener('message', onSync);
    return () => {
      live = false;
      syncChannel?.removeEventListener('message', onSync);
    };
  }, [lookupId, mangaId, slug]);

  if (indexing && manga === null) {
    return <IndexingGate progress={indexingProgress} onCancel={cancelImport} />;
  }

  if (manga === undefined) {
    return <LoadingGate />;
  }

  if (!manga) {
    return <NotFoundGate />;
  }

  if (
    !manga.chapters ||
    manga.chapters.length === 0 ||
    !manga.chapters.some((c) => c.pages && c.pages.length > 0)
  ) {
    return <NoPagesGate manga={manga} />;
  }

  return <ReaderView key={manga.id} manga={manga} initialAllowed={initialAllowed} />;
}
