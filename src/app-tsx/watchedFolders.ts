import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getManga, resumeBackground, type Summary } from '../data';
import { desktopAPI } from '../tauriBridge';
import { onMangaDelete } from '../sync';

const prefix = 'manga-reader:watched-folder:';
const checkInterval = 120_000;

type Chapter = { key: string; name: string; index: number };
type NewChapter = Chapter & { detectedAt: number };
type Watch = { token: string; known: string[]; pending: NewChapter[] };

function readWatch(id: string): Watch | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(prefix + id) ?? 'null');
    if (
      typeof saved?.token === 'string' &&
      Array.isArray(saved.known) &&
      Array.isArray(saved.pending)
    )
      return saved;
  } catch {
    // Local preferences are optional.
  }
}

export function canWatchFolder(manga: Summary) {
  return desktopAPI.isDesktop
    ? Boolean(
        manga.localPath && !/[/\\]comic-archives[/\\][a-f0-9]{64}[/\\]/i.test(manga.localPath),
      )
    : Boolean(manga.handle);
}

async function chaptersFor(id: string): Promise<Chapter[]> {
  if (desktopAPI.isDesktop && desktopAPI.sqliteGetMangaDetails) {
    const manga = await desktopAPI.sqliteGetMangaDetails(id);
    if (!manga) throw new Error('This manga is no longer available.');
    return manga.chapters.map((chapter) => ({
      key: chapter.id ?? chapter.name,
      name: chapter.name,
      index: chapter.index,
    }));
  }
  const manga = await getManga(id);
  if (!manga) throw new Error('This manga is no longer available.');
  return manga.chapters.map((chapter, index) => ({
    key: chapter.id ?? chapter.name,
    name: chapter.name,
    index,
  }));
}

function compareChapters(previous: Watch, chapters: Chapter[], now: number): Watch {
  const known = new Set(previous.known);
  const pending = new Map(previous.pending.map((chapter) => [chapter.key, chapter]));
  return {
    token: previous.token,
    known: chapters.map((chapter) => chapter.key),
    pending: chapters.flatMap((chapter) => {
      const saved = pending.get(chapter.key);
      if (saved) return [{ ...chapter, detectedAt: saved.detectedAt }];
      return known.has(chapter.key) ? [] : [{ ...chapter, detectedAt: now }];
    }),
  };
}

export function useWatchedFolders(library: Summary[], enabled: boolean) {
  const [revision, setRevision] = useState(0);
  const [checking, setChecking] = useState(false);
  const current = useRef({ library, enabled });
  current.current = { library, enabled };
  const running = useRef(false);
  const lastAttempt = useRef(0);
  const changed = useCallback(() => setRevision((value) => value + 1), []);

  const data = useMemo(() => {
    const ids = new Set<string>();
    const entries: (NewChapter & { manga: Summary })[] = [];
    for (const manga of library) {
      if (!canWatchFolder(manga)) continue;
      const watch = readWatch(manga.id);
      if (!watch) continue;
      ids.add(manga.id);
      entries.push(...watch.pending.map((chapter) => ({ ...chapter, manga })));
    }
    entries.sort((a, b) => b.detectedAt - a.detectedAt || a.index - b.index);
    return { ids, entries };
  }, [library, revision]);

  async function toggle(manga: Summary) {
    const key = prefix + manga.id;
    if (readWatch(manga.id)) {
      localStorage.removeItem(key);
      changed();
      return;
    }
    if (!canWatchFolder(manga)) throw new Error('Link a folder to watch for new chapters.');
    const chapters = await chaptersFor(manga.id);
    if (!current.current.library.some((entry) => entry.id === manga.id)) return;
    const watch: Watch = {
      token: crypto.randomUUID(),
      known: chapters.map((chapter) => chapter.key),
      pending: [],
    };
    localStorage.setItem(key, JSON.stringify(watch));
    changed();
  }

  function dismiss(mangaId: string, key: string) {
    const watch = readWatch(mangaId);
    if (!watch) return;
    const next = { ...watch, pending: watch.pending.filter((chapter) => chapter.key !== key) };
    try {
      localStorage.setItem(prefix + mangaId, JSON.stringify(next));
      changed();
    } catch {
      // The chapter can still be opened when preference storage is unavailable.
    }
  }

  const check = useCallback(
    async (manual = false) => {
      const now = Date.now();
      if (
        !current.current.enabled ||
        document.hidden ||
        running.current ||
        (!manual && now - lastAttempt.current < checkInterval)
      )
        return;
      const scan = async () => {
        const items = current.current.library.filter(
          (manga) => canWatchFolder(manga) && readWatch(manga.id),
        );
        if (items.length === 0) return;
        running.current = true;
        lastAttempt.current = now;
        setChecking(true);
        try {
          for (const manga of items) {
            if (!current.current.enabled || document.hidden) break;
            const watch = readWatch(manga.id);
            if (!watch) continue;
            try {
              await resumeBackground(manga.id);
              const chapters = await chaptersFor(manga.id);
              const latest = readWatch(manga.id);
              if (latest?.token !== watch.token) continue;
              const next = compareChapters(latest, chapters, Date.now());
              const serialized = JSON.stringify(next);
              if (serialized !== JSON.stringify(latest)) {
                localStorage.setItem(prefix + manga.id, serialized);
                changed();
              }
            } catch {
              // Try again on the next check after the folder is available.
            }
          }
        } finally {
          running.current = false;
          setChecking(false);
        }
      };
      if (navigator.locks) {
        await navigator.locks.request(
          'manga-reader:watch-folders',
          { ifAvailable: true },
          (lock) => (lock ? scan() : undefined),
        );
      } else {
        await scan();
      }
    },
    [changed],
  );

  useEffect(() => {
    if (!enabled || data.ids.size === 0) return;
    function run() {
      void check().catch(() => {});
    }
    const timer = window.setInterval(run, checkInterval);
    document.addEventListener('visibilitychange', run);
    run();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [check, data.ids.size, enabled]);

  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(prefix)) changed();
    }
    window.addEventListener('storage', refresh);
    const off = onMangaDelete((id) => {
      if (id !== undefined) {
        localStorage.removeItem(prefix + id);
      } else {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const key = localStorage.key(i);
          if (key?.startsWith(prefix)) localStorage.removeItem(key);
        }
      }
      changed();
    });
    return () => {
      window.removeEventListener('storage', refresh);
      off();
    };
  }, [changed]);

  return { ...data, checking, check, toggle, dismiss };
}
