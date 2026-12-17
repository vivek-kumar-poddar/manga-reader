import type { SourceFile } from '../importTypes';
import type { Manga, Page, Position, Settings, Summary } from '../model';
import { limits, withinTime } from '../limits';
import { desktopAPI } from '../tauriBridge';
import {
  ACCESS_CACHE_MAX_ENTRIES,
  ACCESS_CACHE_TTL_MS,
  accessCache,
  clearAccessCache,
  clearDirHandleCache,
  dirHandleCache,
  getAccessCacheEntry,
  pruneExpiredAccessCache,
  setAccessCacheEntry,
  type AccessCacheEntry,
} from '../dirCache';
import { broadcastSync, notifyDelete, onMangaDelete, type SaveProgressResult } from '../sync';
import { ensureLibraryMigrated } from './legacyMigration';

export {
  ACCESS_CACHE_MAX_ENTRIES,
  ACCESS_CACHE_TTL_MS,
  accessCache,
  broadcastSync,
  clearAccessCache,
  clearDirHandleCache,
  dirHandleCache,
  ensureLibraryMigrated,
  getAccessCacheEntry,
  notifyDelete,
  onMangaDelete,
  pruneExpiredAccessCache,
  setAccessCacheEntry,
  type AccessCacheEntry,
  type SaveProgressResult,
};

export type { SourceFile } from '../importTypes';

export const sessionFiles = new Map<string, Map<string, SourceFile>>();

const MAX_COVER_CACHE_ENTRIES = 64;
const MAX_COVER_CACHE_BYTES = 32 * 1024 * 1024;
const coverCache = new Map<string, Blob>();

function setCoverCache(id: string, blob: Blob): void {
  coverCache.delete(id);
  if (blob.size > MAX_COVER_CACHE_BYTES) return;
  let bytes = blob.size;
  for (const cached of coverCache.values()) bytes += cached.size;
  for (const [oldestId, oldest] of coverCache) {
    if (coverCache.size < MAX_COVER_CACHE_ENTRIES && bytes <= MAX_COVER_CACHE_BYTES) break;
    coverCache.delete(oldestId);
    bytes -= oldest.size;
  }
  coverCache.set(id, blob);
}

/** No-op on desktop: Rust StorageCacheState auto-invalidates on SQLite writes. */
export function invalidateSummaryCache(): void {}

/** No-op on desktop: Rust StorageCacheState auto-invalidates on SQLite writes. */
export function invalidateBookmarkCache(): void {}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

export function summary(m: Manga): Summary {
  const chaptersRead = m.chapters.filter((ch) => ch.read).length;
  const lastChapterName = m.chapters[m.lastChapter]?.name ?? m.chapters[0]?.name ?? '';
  const hasProgress = m.chapters.some(
    (ch) => ch.read || (ch.position && (ch.position.page > 0 || ch.position.fraction > 0)),
  );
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
    chapterCount: m.chapters.length,
    chaptersRead,
    lastChapterName,
    hasProgress,
    indexedAt: m.updatedAt,
  };
}

export async function listLibrary(): Promise<Summary[]> {
  if (!desktopAPI.storageListLibrary) {
    throw new Error('storageListLibrary is required on desktop');
  }
  return await desktopAPI.storageListLibrary();
}

export async function getCover(id: string): Promise<Blob | undefined> {
  const cached = coverCache.get(id);
  if (cached) {
    coverCache.delete(id);
    coverCache.set(id, cached);
    return cached;
  }
  if (!desktopAPI.getThumbnail) return undefined;
  const bytes = await desktopAPI.getThumbnail(id);
  if (!bytes) return undefined;
  const blob = new Blob([bytes]);
  setCoverCache(id, blob);
  return blob;
}

export async function getManga(id: string): Promise<Manga | undefined> {
  if (!desktopAPI.sqliteGetManga) {
    throw new Error('sqliteGetManga is required on desktop');
  }
  const manga = await desktopAPI.sqliteGetManga(id);
  if (!manga) return undefined;
  if (!manga.cover && !desktopAPI.getCoverImageUrl) {
    manga.cover = await getCover(manga.id);
  }
  return manga;
}

export async function saveManga(manga: Manga): Promise<void> {
  if (!desktopAPI.sqliteSaveManga) {
    throw new Error('sqliteSaveManga is required on desktop');
  }
  if (manga.cover && desktopAPI.saveThumbnail) {
    const bytes = new Uint8Array(await manga.cover.arrayBuffer());
    await desktopAPI.saveThumbnail(manga.id, bytes);
    setCoverCache(manga.id, manga.cover);
  }
  const result = await desktopAPI.sqliteSaveManga(manga);
  manga.updatedAt = result.updatedAt;
  manga.revision = result.revision;
  manga.slug = result.slug;
  clearDirHandleCache(manga.id);
  broadcastSync({ type: 'library', id: manga.id });
}

export async function saveProgress(
  m: Manga,
  chapterIndex: number,
  position: Position,
  read: boolean,
  bookmarks?: Position[],
  updateLast = false,
): Promise<SaveProgressResult> {
  if (!desktopAPI.sqliteSaveProgress) {
    throw new Error('sqliteSaveProgress is required on desktop');
  }
  const result = await desktopAPI.sqliteSaveProgress({
    mangaId: m.id,
    chapterIndex,
    position,
    read,
    bookmarks,
    updateLast,
    expectedRevision: m.revision,
    expectedUpdatedAt: m.updatedAt,
  });
  if (result === 'saved') {
    broadcastSync({ type: 'progress', id: m.id, origin: 'progress-save' });
  }
  return result;
}

export async function getBookmarkedMangaIds(): Promise<Set<string>> {
  if (!desktopAPI.storageGetBookmarkedMangaIds) {
    throw new Error('storageGetBookmarkedMangaIds is required on desktop');
  }
  const res = await desktopAPI.storageGetBookmarkedMangaIds();
  return new Set(res.allBookmarkedIds);
}

export async function getMangaBookmarkedIds(): Promise<Set<string>> {
  if (!desktopAPI.storageGetBookmarkedMangaIds) {
    throw new Error('storageGetBookmarkedMangaIds is required on desktop');
  }
  const res = await desktopAPI.storageGetBookmarkedMangaIds();
  return new Set(res.mangaBookmarkedIds);
}

export async function addBookmark(
  mangaId: string,
  chapterName: string,
  position: Position,
): Promise<Position[]> {
  if (!desktopAPI.sqliteAddBookmark) {
    throw new Error('sqliteAddBookmark is required on desktop');
  }
  const list = await desktopAPI.sqliteAddBookmark({ mangaId, chapterName, position });
  broadcastSync({ type: 'progress', id: mangaId });
  return list;
}

export async function removeBookmark(
  mangaId: string,
  chapterName: string,
  position: Position,
): Promise<Position[]> {
  if (!desktopAPI.sqliteRemoveBookmark) {
    throw new Error('sqliteRemoveBookmark is required on desktop');
  }
  const list = await desktopAPI.sqliteRemoveBookmark({ mangaId, chapterName, position });
  broadcastSync({ type: 'progress', id: mangaId });
  return list;
}

export async function setBookmarkNote(
  mangaId: string,
  chapterName: string,
  position: Position,
): Promise<void> {
  if (!desktopAPI.sqliteSetBookmarkNote) throw new Error('Bookmark notes are unavailable.');
  await desktopAPI.sqliteSetBookmarkNote({ mangaId, chapterName, position });
  broadcastSync({ type: 'progress', id: mangaId });
}

export async function toggleMangaBookmark(mangaId: string): Promise<boolean> {
  if (!desktopAPI.sqliteToggleMangaBookmark) {
    throw new Error('sqliteToggleMangaBookmark is required on desktop');
  }
  const bookmarked = await desktopAPI.sqliteToggleMangaBookmark(mangaId);
  broadcastSync({ type: 'progress', id: mangaId });
  return bookmarked;
}

export async function markAllChapters(mangaId: string, read: boolean): Promise<void> {
  if (!desktopAPI.sqliteMarkAllChapters) {
    throw new Error('sqliteMarkAllChapters is required on desktop');
  }
  await desktopAPI.sqliteMarkAllChapters(mangaId, read);
  broadcastSync({ type: 'library', id: mangaId });
}

function resetLibraryCaches(): void {
  coverCache.clear();
  sessionFiles.clear();
  clearDirHandleCache();
  notifyDelete();
  broadcastSync({ type: 'library' });
}

export async function deleteManga(id: string): Promise<void> {
  if (!desktopAPI.repoDeleteManga) {
    throw new Error('repoDeleteManga is required on desktop');
  }
  await desktopAPI.repoDeleteManga(id);
  coverCache.delete(id);
  sessionFiles.delete(id);
  clearDirHandleCache(id);
  notifyDelete(id);
  broadcastSync({ type: 'library', id });
}

export async function clearLibrary(): Promise<void> {
  if (!desktopAPI.repoClearLibrary) {
    throw new Error('repoClearLibrary is required on desktop');
  }
  await desktopAPI.repoClearLibrary();
  resetLibraryCaches();
}

export async function resetProgress(): Promise<void> {
  if (!desktopAPI.sqliteResetProgress) {
    throw new Error('sqliteResetProgress is required on desktop');
  }
  await desktopAPI.sqliteResetProgress();
  broadcastSync({ type: 'progress' });
}

export async function getStoredSettings(): Promise<Settings | undefined> {
  if (!desktopAPI.storageGetSettings) {
    throw new Error('storageGetSettings is required on desktop');
  }
  return await desktopAPI.storageGetSettings();
}

export async function saveStoredSettings(settings: Settings): Promise<Settings> {
  if (!desktopAPI.storageSaveSettings) {
    throw new Error('storageSaveSettings is required on desktop');
  }
  return await desktopAPI.storageSaveSettings(settings);
}

export async function exportBackupBlob(): Promise<Blob> {
  return new Blob([await exportBackup()], { type: 'application/json' });
}

export async function exportBackup(): Promise<string> {
  if (!desktopAPI.exportBackup) {
    throw new Error('exportBackup is required on desktop');
  }
  return await desktopAPI.exportBackup();
}

export async function restoreBackup(
  backup: { manga: Manga[]; settings: Settings } | string,
): Promise<Settings> {
  if (!desktopAPI.restoreBackup) {
    throw new Error('restoreBackup is required on desktop');
  }
  const payload = typeof backup === 'string' ? backup : JSON.stringify(backup);
  const restored = await desktopAPI.restoreBackup(payload);
  resetLibraryCaches();
  return restored;
}

export async function importBackupFromFile(): Promise<Settings | null> {
  if (!desktopAPI.importBackupFromFile) {
    throw new Error('importBackupFromFile is required on desktop');
  }
  const restored = await desktopAPI.importBackupFromFile();
  if (restored) {
    resetLibraryCaches();
  }
  return restored;
}

export async function fileFor(m: Manga, p: Page): Promise<File> {
  const session = sessionFiles.get(m.id);
  if (session) {
    const entry = session.get(p.path);
    if (entry) return entry instanceof File ? entry : await entry.getFile();
  }

  if (!desktopAPI.storageReadMangaPage) {
    throw new Error('storageReadMangaPage is required on desktop');
  }

  const buffer = await withinTime(
    desktopAPI.storageReadMangaPage(m.id, p.path, m.localPath),
    limits.ioTimeoutMs,
    `Reading file ${p.path}`,
  );
  if (!buffer) {
    throw new Error(`Missing or unreadable file: ${p.path}`);
  }
  const fileName = p.name || p.path.split('/').at(-1) || 'image.webp';
  return new File([buffer], fileName);
}

export async function access(
  manga: Pick<Manga, 'id' | 'localPath'>,
  request = false,
): Promise<boolean> {
  if (sessionFiles.has(manga.id)) return true;
  if (!desktopAPI.storageCheckAccess) return false;
  return await desktopAPI.storageCheckAccess(manga.id, manga.localPath, request);
}

// Native cover requests regenerate missing previews through the image protocol.
export async function rebuildThumbnails(
  _ids: string[],
  signal: AbortSignal,
  _progress: (done: number) => void,
): Promise<number | null> {
  signal.throwIfAborted();
  if (!desktopAPI.clearThumbnails) throw new Error('Thumbnail cache unavailable.');
  await desktopAPI.clearThumbnails();
  return null;
}
