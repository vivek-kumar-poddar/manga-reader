import { useEffect, useState } from 'react';
import { parseSettings, type Settings } from '../data';

const prefix = 'manga-reader:reader-preferences:';
const layoutKeys = ['mode', 'layout', 'maxWidth', 'direction', 'spread', 'singleCover'] as const;
export type MangaReaderLayout = Partial<Pick<Settings, (typeof layoutKeys)[number]>>;
const playbackKeys = ['seconds', 'customSeconds', 'endAction', 'advance', 'resumeDelay'] as const;
export type MangaPlayback = Partial<Pick<Settings, (typeof playbackKeys)[number]>>;
type MangaReaderPreferences = MangaReaderLayout & MangaPlayback & { zoom?: number };

function loadPreferences(key: string): MangaReaderPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    const settings = parseSettings(saved);
    const values = Object.fromEntries(
      [...layoutKeys, ...playbackKeys]
        .filter((field) => Object.hasOwn(saved, field))
        .map((field) => [field, settings[field]]),
    );
    const zoom =
      typeof saved.zoom === 'number' && Number.isFinite(saved.zoom)
        ? Math.min(3, Math.max(0.5, saved.zoom))
        : undefined;
    return {
      ...values,
      ...(zoom !== undefined ? { zoom } : {}),
    };
  } catch {
    return {};
  }
}

export function clearMangaReaderPreferences(id?: string) {
  try {
    if (id !== undefined) {
      localStorage.removeItem(prefix + id);
      return;
    }
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable in a private or restricted browser profile.
  }
}

export function useMangaReaderPreferences(id: string) {
  const key = prefix + id;
  const [saved, setSaved] = useState(() => loadPreferences(key));
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === null || event.key === key) setSaved(loadPreferences(key));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  function save(values: MangaReaderPreferences) {
    setSaved(values);
    try {
      if (Object.keys(values).length) localStorage.setItem(key, JSON.stringify(values));
      else localStorage.removeItem(key);
    } catch {
      // Keep the preferences for this reading session.
    }
  }

  const hasPlayback = playbackKeys.some((field) => Object.hasOwn(saved, field));
  const hasLayout =
    saved.zoom !== undefined || layoutKeys.some((field) => Object.hasOwn(saved, field));

  function resetPlayback() {
    const next = { ...saved };
    for (const key of playbackKeys) delete next[key];
    save(next);
  }

  function resetLayout() {
    const next = { ...saved };
    for (const key of layoutKeys) delete next[key];
    delete next.zoom;
    save(next);
  }

  return { saved, save, hasPlayback, hasLayout, resetPlayback, resetLayout };
}
