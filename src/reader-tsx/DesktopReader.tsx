import { useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useApp } from '../app-tsx';
import { errorMessage, syncChannel } from '../data';
import { mangaPath } from '../paths';
import { desktopAPI, type OpenReaderRequest, type OpenReaderResponse } from '../tauriBridge';
import type { ReaderImportStatus } from '../Reader';
import { IndexingGate, LoadingGate, NoPagesGate, NotFoundGate } from './ReaderGates';
import { ReaderView } from './ReaderView';

function queryNumber(query: URLSearchParams, name: string, min: number) {
  const raw = query.get(name);
  if (raw === null) return undefined;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= min ? value : undefined;
}

export function DesktopReader({ indexing, indexingProgress, cancelImport }: ReaderImportStatus) {
  const { mangaId, slug, chapterSegment } = useParams();
  const { notify } = useApp();
  const location = useLocation();
  const routeKey = location.pathname + location.search;
  const resetChapter = location.state?.resetReaderChapter === true;
  const [session, setSession] = useState<{
    routeKey: string;
    response: OpenReaderResponse | null;
  }>();
  const sessionRef = useRef(session);
  const nextChapter = useRef<{ routeKey: string; response: OpenReaderResponse } | undefined>(
    undefined,
  );
  sessionRef.current = session;

  useEffect(() => {
    const loadReader = desktopAPI.sqliteOpenReader;
    if (!loadReader) return;
    let live = true;
    let generation = 0;
    let prefetchTimer: ReturnType<typeof setTimeout> | undefined;
    const query = new URLSearchParams(location.search);
    const rawOffset = query.get('offset');
    const offset = rawOffset === null ? undefined : Number(rawOffset);
    const request: OpenReaderRequest = {
      mangaId,
      slug,
      chapterSegment,
      chapterScoped: true,
      queryChapter: queryNumber(query, 'chapter', 0),
    };

    const publish = (response: OpenReaderResponse | null) => {
      if (!live) return;
      setSession({ routeKey, response });
      clearTimeout(prefetchTimer);
      if (
        response?.chapterManifest &&
        response.accessible &&
        response.chapterIndex + 1 < response.chapterManifest.length
      ) {
        const index = response.chapterIndex + 1;
        const canonical = mangaPath(response.manga, index);
        prefetchTimer = setTimeout(() => {
          const current = generation;
          void loadReader({
            mangaId: response.manga.id,
            queryChapter: index,
            chapterScoped: true,
          })
            .then((next) => {
              if (
                live &&
                current === generation &&
                next?.manga.revision === response.manga.revision &&
                next
              ) {
                nextChapter.current = { routeKey: canonical, response: next };
              }
            })
            .catch(() => {});
        }, 600);
      }
    };

    const load = (initial = false) => {
      const current = ++generation;
      void loadReader({
        ...request,
        queryPage: initial ? (resetChapter ? 1 : queryNumber(query, 'page', 1)) : undefined,
        queryOffset: initial && Number.isFinite(offset) ? offset : undefined,
      })
        .then((response) => {
          if (live && current === generation) publish(response ?? null);
        })
        .catch((error) => {
          if (live && current === generation) {
            notify(errorMessage(error));
            publish(null);
          }
        });
    };

    const previous = sessionRef.current?.response;
    const prefetched =
      nextChapter.current?.routeKey === routeKey ? nextChapter.current.response : undefined;
    nextChapter.current = undefined;
    if (
      !location.search &&
      !resetChapter &&
      previous &&
      mangaPath(previous.manga, previous.chapterIndex) === routeKey
    ) {
      publish(previous);
    } else if (prefetched) {
      const chapter = prefetched.manga.chapters[prefetched.chapterIndex];
      if (resetChapter && chapter?.pages[0]) {
        chapter.position = { page: 0, path: chapter.pages[0].path, fraction: 0 };
      }
      publish(prefetched);
    } else {
      load(true);
    }

    const onSync = (event: MessageEvent) => {
      if (event.data?.sameWindow && event.data?.type === 'progress') return;
      const id = sessionRef.current?.response?.manga.id ?? mangaId;
      if (event.data?.id && event.data.id !== id) return;
      clearTimeout(prefetchTimer);
      nextChapter.current = undefined;
      load();
    };
    syncChannel?.addEventListener('message', onSync);
    return () => {
      live = false;
      clearTimeout(prefetchTimer);
      syncChannel?.removeEventListener('message', onSync);
    };
  }, [routeKey, mangaId, slug, chapterSegment, location.search, resetChapter, notify]);

  const current = session?.routeKey === routeKey;
  const response = session?.response;
  if (
    !current &&
    (!response || (mangaId ? response.manga.id !== mangaId : response.manga.slug !== slug))
  ) {
    return <LoadingGate />;
  }
  if (!response) {
    return indexing ? (
      <IndexingGate progress={indexingProgress} onCancel={cancelImport} />
    ) : (
      <NotFoundGate />
    );
  }
  const { manga, accessible, chapterIndex, chapterManifest } = response;
  if (!manga.chapters[chapterIndex]?.pages.length) return <NoPagesGate manga={manga} />;
  return (
    <ReaderView
      key={manga.id}
      manga={manga}
      initialAllowed={accessible}
      desktopChapterIndex={chapterIndex}
      chapterManifest={chapterManifest}
      canonicalize={current}
    />
  );
}
