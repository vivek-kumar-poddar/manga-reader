export interface AccessCacheEntry {
  granted: boolean;
  timestamp: number;
  expiresAt: number;
}

export const ACCESS_CACHE_TTL_MS = 7500;
export const ACCESS_CACHE_MAX_ENTRIES = 1024;
const MAX_CACHED_DIR_HANDLES = 500;
export const dirHandleCache = new Map<string, FileSystemDirectoryHandle>();

export function cacheDirectory(key: string, handle: FileSystemDirectoryHandle): void {
  if (dirHandleCache.size >= MAX_CACHED_DIR_HANDLES && !dirHandleCache.has(key)) {
    const oldest = dirHandleCache.keys().next().value;
    if (oldest !== undefined) dirHandleCache.delete(oldest);
  }
  dirHandleCache.set(key, handle);
}

export const accessCache = new Map<string, AccessCacheEntry>();
export const accessInFlight = new Map<string, Promise<boolean>>();

export function pruneExpiredAccessCache(now = Date.now()): void {
  for (const [key, entry] of accessCache.entries()) {
    if (entry.expiresAt <= now) {
      accessCache.delete(key);
    }
  }
}

export function getAccessCacheEntry(
  mangaId: string,
  now = Date.now(),
): AccessCacheEntry | undefined {
  const entry = accessCache.get(mangaId);
  if (!entry) return undefined;
  if (entry.expiresAt <= now) {
    accessCache.delete(mangaId);
    return undefined;
  }
  return entry;
}

export function setAccessCacheEntry(mangaId: string, granted: boolean, now = Date.now()): void {
  if (accessCache.has(mangaId)) {
    accessCache.delete(mangaId);
  } else if (accessCache.size >= ACCESS_CACHE_MAX_ENTRIES) {
    pruneExpiredAccessCache(now);
    if (accessCache.size >= ACCESS_CACHE_MAX_ENTRIES) {
      const oldest = accessCache.keys().next().value;
      if (oldest !== undefined) accessCache.delete(oldest);
    }
  }
  accessCache.set(mangaId, {
    granted,
    timestamp: now,
    expiresAt: now + ACCESS_CACHE_TTL_MS,
  });
}

export function clearAccessCache(mangaId?: string): void {
  if (mangaId) {
    accessCache.delete(mangaId);
    accessInFlight.delete(mangaId);
  } else {
    accessCache.clear();
    accessInFlight.clear();
  }
}

export function clearDirHandleCache(mangaId?: string): void {
  clearAccessCache(mangaId);
  if (mangaId) {
    const prefix = `${mangaId}:`;
    for (const key of dirHandleCache.keys()) {
      if (key.startsWith(prefix)) {
        dirHandleCache.delete(key);
      }
    }
  } else {
    dirHandleCache.clear();
  }
}
