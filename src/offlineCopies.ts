import type { Manga, Page } from './model';
import { readProfile, writeProfile } from './profilePreferences';

const prefix = 'manga-reader:offline-copy:';
const cachePrefix = 'manga-reader-offline:';
type OfflineCopy = { cacheName: string; pages: number };
const saving = new Map<string, AbortController>();

export function supportsOfflineCopies() {
  return typeof window !== 'undefined' && 'caches' in window;
}

export function offlineCopy(id: string): OfflineCopy | undefined {
  const copy = readProfile<OfflineCopy | undefined>(prefix + id, undefined);
  return copy?.cacheName.startsWith(cachePrefix + id + ':') ? copy : undefined;
}

function pageKey(page: Page) {
  const url = new URL('/_manga-offline-page', location.href);
  url.search = new URLSearchParams({
    path: page.path,
    size: String(page.size ?? 0),
    modified: String(page.modified ?? 0),
  }).toString();
  return url.href;
}

export async function hasOfflineCopy(id: string) {
  const copy = offlineCopy(id);
  return !!copy && supportsOfflineCopies() && caches.has(copy.cacheName).catch(() => false);
}

export async function offlinePage(id: string, page: Page): Promise<File | undefined> {
  const copy = offlineCopy(id);
  if (!copy || !supportsOfflineCopies()) return;
  try {
    const response = await caches.match(pageKey(page), { cacheName: copy.cacheName });
    if (response) {
      const blob = await response.blob();
      return new File([blob], page.name, { type: blob.type, lastModified: page.modified });
    }
  } catch {
    // The current source remains available when a cached copy is evicted.
  }
}

export async function saveOfflineCopy(
  manga: Manga,
  read: (page: Page) => Promise<File>,
  signal?: AbortSignal,
) {
  if (!supportsOfflineCopies()) throw new Error('Offline storage is unavailable in this browser.');
  if (saving.has(manga.id)) throw new Error('An offline copy is already being saved.');
  const controller = new AbortController();
  saving.set(manga.id, controller);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const stage = async () => {
    controller.signal.throwIfAborted();
    const previous = offlineCopy(manga.id);
    const name = cachePrefix + manga.id + ':' + crypto.randomUUID();
    const cache = await caches.open(name);
    let pages = 0;
    try {
      for (const chapter of manga.chapters) {
        for (const page of chapter.pages) {
          controller.signal.throwIfAborted();
          const file = await read(page);
          controller.signal.throwIfAborted();
          if (file.size > 100 * 1024 * 1024) throw new Error('A page exceeds the 100 MiB limit.');
          await cache.put(
            pageKey(page),
            new Response(file, {
              headers: { 'Content-Type': file.type || 'application/octet-stream' },
            }),
          );
          pages++;
        }
      }
      controller.signal.throwIfAborted();
      if (!pages) throw new Error('This manga has no pages to save.');
      writeProfile(prefix + manga.id, { cacheName: name, pages });
      if (previous) await caches.delete(previous.cacheName).catch(() => {});
    } catch (error) {
      await caches.delete(name).catch(() => {});
      throw error;
    }
  };
  try {
    if (navigator.locks) {
      await navigator.locks.request(prefix + manga.id, { signal: controller.signal }, stage);
    } else {
      await stage();
    }
  } finally {
    saving.delete(manga.id);
    signal?.removeEventListener('abort', abort);
  }
}

export function cancelOfflineCopy(id: string) {
  saving.get(id)?.abort();
}

export async function removeOfflineCopy(id: string) {
  cancelOfflineCopy(id);
  const remove = async () => {
    const copy = offlineCopy(id);
    if (copy && supportsOfflineCopies()) await caches.delete(copy.cacheName);
    writeProfile(prefix + id, undefined);
  };
  if (navigator.locks) await navigator.locks.request(prefix + id, remove);
  else await remove();
}

export function forgetOfflineCopies(id?: string) {
  if (!supportsOfflineCopies()) return;
  if (id !== undefined) {
    void removeOfflineCopy(id).catch(() => {});
    return;
  }
  const ids = new Set(saving.keys());
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) ids.add(key.slice(prefix.length));
  }
  for (const item of ids) void removeOfflineCopy(item).catch(() => {});
}
