import {
  type LibraryRepo,
  type Manga,
  type Summary,
  type Position,
  type Page,
  type Settings,
} from '../model';
import { limits, assertPathLimits, withinTime } from '../limits';
import { desktopAPI } from '../tauriBridge';
import { ensureLibraryMigrated } from './legacyMigration';
import { parseSettings } from './validation';
import {
  type MangaDeleteListener,
  onMangaDelete,
  notifyDelete,
  type StorageSyncMessage,
  syncChannel,
  onStorageSync,
  broadcastSync,
  type SaveProgressResult,
} from '../sync';
import {
  type AccessCacheEntry,
  ACCESS_CACHE_TTL_MS,
  dirHandleCache,
  accessCache,
  accessInFlight,
  clearAccessCache,
  clearDirHandleCache,
} from '../dirCache';

export type SourceFile = File | { getFile(): Promise<File> };
export const sessionFiles = new Map<string, Map<string, SourceFile>>();

export {
  type LibraryRepo,
  type MangaDeleteListener,
  onMangaDelete,
  notifyDelete,
  type StorageSyncMessage,
  syncChannel,
  onStorageSync,
  broadcastSync,
  type AccessCacheEntry,
  ACCESS_CACHE_TTL_MS,
  dirHandleCache,
  accessCache,
  clearAccessCache,
  clearDirHandleCache,
  type SaveProgressResult,
  ensureLibraryMigrated,
};

export class TauriSqliteLibraryRepo implements LibraryRepo {
  private cachedSummaries: Summary[] | null = null;
  private cachedAllBookmarkedIds: Set<string> | null = null;
  private cachedMangaBookmarkedIds: Set<string> | null = null;
  private bookmarkCachePromise: Promise<void> | null = null;
  private bookmarkGeneration = 0;

  invalidateCaches(): void {
    this.bookmarkGeneration++;
    this.cachedSummaries = null;
    this.cachedAllBookmarkedIds = null;
    this.cachedMangaBookmarkedIds = null;
    this.bookmarkCachePromise = null;
  }

  async listLibrary(): Promise<Summary[]> {
    if (this.cachedSummaries) {
      return this.cachedSummaries.slice();
    }
    if (!desktopAPI.sqliteListLibrary) {
      throw new Error('desktopAPI.sqliteListLibrary is required on desktop');
    }
    const entries = await desktopAPI.sqliteListLibrary();
    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    this.cachedSummaries = entries;
    return entries.slice();
  }

  async getManga(id: string): Promise<Manga | undefined> {
    if (!desktopAPI.sqliteGetManga) {
      throw new Error('desktopAPI.sqliteGetManga is required on desktop');
    }
    const m = await desktopAPI.sqliteGetManga(id);
    if (!m) return undefined;
    if (!m.cover) {
      m.cover = await this.getCover(id);
    }
    return m;
  }

  async getCover(id: string): Promise<Blob | undefined> {
    if (desktopAPI.getThumbnail) {
      try {
        const buf = await desktopAPI.getThumbnail(id);
        if (buf && buf.byteLength > 0) {
          return new Blob([buf], { type: 'image/webp' });
        }
      } catch (err) {
        console.warn(
          `[TauriSqliteLibraryRepo.getCover] Failed to read native thumbnail for "${id}":`,
          err,
        );
      }
    }
    return undefined;
  }

  async allManga(): Promise<Manga[]> {
    const summaries = await this.listLibrary();
    const results = await Promise.all(summaries.map((s) => this.getManga(s.id)));
    return results.filter((m): m is Manga => Boolean(m));
  }

  async saveManga(manga: Manga): Promise<void> {
    if (!desktopAPI.sqliteSaveManga) {
      throw new Error('desktopAPI.sqliteSaveManga is required on desktop');
    }
    const meta = await desktopAPI.sqliteSaveManga(manga);
    manga.updatedAt = meta.updatedAt;
    manga.revision = meta.revision;
    manga.slug = meta.slug;
    if (manga.cover instanceof Blob && desktopAPI.saveThumbnail) {
      void manga.cover
        .arrayBuffer()
        .then((ab) => desktopAPI.saveThumbnail?.(manga.id, ab))
        .catch((err) => {
          console.warn(
            `[TauriSqliteLibraryRepo.saveManga] Failed to cache thumbnail for "${manga.id}":`,
            err,
          );
        });
    }
    this.invalidateCaches();
    clearDirHandleCache(manga.id);
    broadcastSync({ type: 'library', id: manga.id });
  }

  async saveProgress(
    m: Manga,
    index: number,
    position: Position,
    read: boolean,
    bookmarks?: Position[],
    updateLast = true,
  ): Promise<SaveProgressResult> {
    if (!m || !m.chapters || !m.chapters[index]) {
      return 'missing';
    }
    if (!desktopAPI.sqliteSaveProgress) {
      throw new Error('desktopAPI.sqliteSaveProgress is required on desktop');
    }
    const result = await desktopAPI.sqliteSaveProgress({
      mangaId: m.id,
      chapterIndex: index,
      position,
      read,
      bookmarks,
      updateLast,
      expectedRevision: m.revision,
      expectedUpdatedAt: m.updatedAt,
    });
    if (result === 'saved') {
      this.invalidateCaches();
      broadcastSync({ type: 'progress', id: m.id });
    }
    return result;
  }

  private async ensureBookmarks(): Promise<void> {
    if (this.cachedAllBookmarkedIds && this.cachedMangaBookmarkedIds) {
      return;
    }
    if (!this.bookmarkCachePromise) {
      const currentGen = ++this.bookmarkGeneration;
      this.bookmarkCachePromise = (async () => {
        try {
          if (!desktopAPI.sqliteGetBookmarkedMangaIds) {
            throw new Error('desktopAPI.sqliteGetBookmarkedMangaIds is required on desktop');
          }
          const { allBookmarkedIds, mangaBookmarkedIds } =
            await desktopAPI.sqliteGetBookmarkedMangaIds();
          if (this.bookmarkGeneration === currentGen) {
            this.cachedAllBookmarkedIds = new Set(allBookmarkedIds);
            this.cachedMangaBookmarkedIds = new Set(mangaBookmarkedIds);
          }
        } finally {
          if (this.bookmarkGeneration === currentGen) {
            this.bookmarkCachePromise = null;
          }
        }
      })();
    }
    await this.bookmarkCachePromise;
  }

  async getBookmarkedMangaIds(): Promise<Set<string>> {
    await this.ensureBookmarks();
    return new Set(this.cachedAllBookmarkedIds ?? []);
  }

  async getMangaBookmarkedIds(): Promise<Set<string>> {
    await this.ensureBookmarks();
    return new Set(this.cachedMangaBookmarkedIds ?? []);
  }

  async addBookmark(mangaId: string, chapterName: string, position: Position): Promise<Position[]> {
    if (!desktopAPI.sqliteAddBookmark) {
      throw new Error('desktopAPI.sqliteAddBookmark is required on desktop');
    }
    const res = await desktopAPI.sqliteAddBookmark({ mangaId, chapterName, position });
    this.cachedAllBookmarkedIds = null;
    this.cachedMangaBookmarkedIds = null;
    this.bookmarkGeneration++;
    broadcastSync({ type: 'progress', id: mangaId });
    return res;
  }

  async removeBookmark(
    mangaId: string,
    chapterName: string,
    position: Position,
  ): Promise<Position[]> {
    if (!desktopAPI.sqliteRemoveBookmark) {
      throw new Error('desktopAPI.sqliteRemoveBookmark is required on desktop');
    }
    const res = await desktopAPI.sqliteRemoveBookmark({ mangaId, chapterName, position });
    this.cachedAllBookmarkedIds = null;
    this.cachedMangaBookmarkedIds = null;
    this.bookmarkGeneration++;
    broadcastSync({ type: 'progress', id: mangaId });
    return res;
  }

  async deleteManga(id: string): Promise<void> {
    if (desktopAPI.repoDeleteManga) {
      await desktopAPI.repoDeleteManga(id);
    } else if (desktopAPI.sqliteDeleteManga) {
      await desktopAPI.sqliteDeleteManga(id);
    } else {
      throw new Error('desktopAPI.repoDeleteManga is required on desktop');
    }
    this.invalidateCaches();
    clearDirHandleCache(id);
    notifyDelete(id);
    broadcastSync({ type: 'library', id });
  }

  async clearLibrary(): Promise<void> {
    if (desktopAPI.repoClearLibrary) {
      await desktopAPI.repoClearLibrary();
    } else if (desktopAPI.sqliteClearLibrary) {
      await desktopAPI.sqliteClearLibrary();
    } else {
      throw new Error('desktopAPI.repoClearLibrary is required on desktop');
    }
    this.invalidateCaches();
    clearDirHandleCache();
    notifyDelete();
    broadcastSync({ type: 'library' });
  }

  async resetProgress(): Promise<void> {
    if (!desktopAPI.sqliteResetProgress) {
      throw new Error('desktopAPI.sqliteResetProgress is required on desktop');
    }
    await desktopAPI.sqliteResetProgress();
    this.invalidateCaches();
    broadcastSync({ type: 'progress' });
  }

  async toggleMangaBookmark(mangaId: string): Promise<boolean> {
    if (!desktopAPI.sqliteToggleMangaBookmark) {
      throw new Error('desktopAPI.sqliteToggleMangaBookmark is required on desktop');
    }
    const bookmarked = await desktopAPI.sqliteToggleMangaBookmark(mangaId);
    this.cachedAllBookmarkedIds = null;
    this.cachedMangaBookmarkedIds = null;
    this.bookmarkGeneration++;
    broadcastSync({ type: 'progress', id: mangaId });
    return bookmarked;
  }

  async markAllChapters(mangaId: string, read: boolean): Promise<void> {
    if (!desktopAPI.sqliteMarkAllChapters) {
      throw new Error('desktopAPI.sqliteMarkAllChapters is required on desktop');
    }
    await desktopAPI.sqliteMarkAllChapters(mangaId, read);
    this.invalidateCaches();
    broadcastSync({ type: 'library', id: mangaId });
  }

  async getStoredSettings(): Promise<Settings | undefined> {
    if (!desktopAPI.sqliteGetSettings) {
      throw new Error('desktopAPI.sqliteGetSettings is required on desktop');
    }
    const s = await desktopAPI.sqliteGetSettings();
    if (!s) return undefined;
    try {
      return parseSettings(s);
    } catch (err) {
      console.warn('[TauriSqliteLibraryRepo.getStoredSettings] Malformed settings in SQLite:', err);
      return undefined;
    }
  }

  async saveStoredSettings(settings: Settings): Promise<Settings> {
    const validated = parseSettings(settings);
    if (!desktopAPI.sqliteSaveSettings) {
      throw new Error('desktopAPI.sqliteSaveSettings is required on desktop');
    }
    await desktopAPI.sqliteSaveSettings(validated);
    return validated;
  }

  async exportBackup(): Promise<string> {
    if (!desktopAPI.exportBackup) {
      throw new Error('desktopAPI.exportBackup is required on desktop');
    }
    return await desktopAPI.exportBackup();
  }

  async restoreBackup(backup: { manga: Manga[]; settings: Settings } | string): Promise<Settings> {
    if (!desktopAPI.restoreBackup) {
      throw new Error('desktopAPI.restoreBackup is required on desktop');
    }
    const jsonStr =
      typeof backup === 'string'
        ? backup
        : JSON.stringify({
            version: 2,
            manga: backup.manga,
            settings: backup.settings,
          });
    const validatedSettings = await desktopAPI.restoreBackup(jsonStr);
    this.invalidateCaches();
    clearDirHandleCache();
    notifyDelete();
    broadcastSync({ type: 'library' });
    return validatedSettings;
  }

  async importBackupFromFile(): Promise<Settings | null> {
    if (!desktopAPI.importBackupFromFile) {
      throw new Error('desktopAPI.importBackupFromFile is required on desktop');
    }
    const applied = await desktopAPI.importBackupFromFile();
    if (!applied) return null;
    const validatedSettings = parseSettings(applied);
    this.invalidateCaches();
    clearDirHandleCache();
    notifyDelete();
    broadcastSync({ type: 'library' });
    return validatedSettings;
  }
}

export function invalidateSummaryCache(): void {
  getRepo().invalidateCaches?.();
}

export function invalidateBookmarkCache(): void {
  getRepo().invalidateCaches?.();
}

syncChannel?.addEventListener('message', () => {
  activeRepo.invalidateCaches?.();
  clearDirHandleCache();
});

onMangaDelete((id) => {
  if (id) void desktopAPI.stopBackground?.(id);
  else void desktopAPI.stopAllBackground?.();
});

export const summary = (m: Manga): Summary => {
  const { chapters, cover: _cover, ...rest } = m;

  return {
    ...rest,
    chapterCount: chapters.length,
    chaptersRead: chapters.filter((c) => c.read).length,
    lastChapterName: chapters[m.lastChapter]?.name || '',
    hasProgress: chapters.some((c) => Boolean(c.position)),
    indexedAt: m.updatedAt,
    revision: m.revision ?? 1,
  };
};

let activeRepo: LibraryRepo = new TauriSqliteLibraryRepo();

export function setRepo(newRepo: LibraryRepo): void {
  activeRepo = newRepo;
}

export function getRepo(): LibraryRepo {
  return activeRepo;
}

export const repo: LibraryRepo = {
  listLibrary: () => activeRepo.listLibrary(),
  getManga: (id: string) => activeRepo.getManga(id),
  getCover: (id: string) => activeRepo.getCover(id),
  allManga: () => activeRepo.allManga(),
  saveManga: (m: Manga) => activeRepo.saveManga(m),
  saveProgress: (m, index, position, read, bookmarks, updateLast) =>
    activeRepo.saveProgress(m, index, position, read, bookmarks, updateLast),
  getBookmarkedMangaIds: () => activeRepo.getBookmarkedMangaIds(),
  getMangaBookmarkedIds: () => activeRepo.getMangaBookmarkedIds(),
  addBookmark: (mangaId, chapterName, position) =>
    activeRepo.addBookmark(mangaId, chapterName, position),
  removeBookmark: (mangaId, chapterName, position) =>
    activeRepo.removeBookmark(mangaId, chapterName, position),
  deleteManga: (id: string) => activeRepo.deleteManga(id),
  clearLibrary: () => activeRepo.clearLibrary(),
  resetProgress: () => activeRepo.resetProgress(),
  toggleMangaBookmark: (mangaId: string) => activeRepo.toggleMangaBookmark(mangaId),
  markAllChapters: (mangaId: string, read: boolean) => activeRepo.markAllChapters(mangaId, read),
  getStoredSettings: () => activeRepo.getStoredSettings(),
  saveStoredSettings: (settings: Settings) => activeRepo.saveStoredSettings(settings),
  exportBackup: () => (activeRepo.exportBackup ? activeRepo.exportBackup() : Promise.resolve('')),
  restoreBackup: (backup) => activeRepo.restoreBackup(backup),
  importBackupFromFile: () =>
    activeRepo.importBackupFromFile ? activeRepo.importBackupFromFile() : Promise.resolve(null),
  invalidateCaches: () => activeRepo.invalidateCaches?.(),
};

export const listLibrary = async (): Promise<Summary[]> => repo.listLibrary();
export const getManga = async (id: string): Promise<Manga | undefined> => repo.getManga(id);
export const getCover = async (id: string): Promise<Blob | undefined> => repo.getCover(id);
export const allManga = async (): Promise<Manga[]> => repo.allManga();
export const saveManga = async (m: Manga): Promise<void> => repo.saveManga(m);
export const saveProgress = async (
  m: Manga,
  index: number,
  position: Position,
  read: boolean,
  bookmarks?: Position[],
  updateLast = true,
): Promise<SaveProgressResult> =>
  repo.saveProgress(m, index, position, read, bookmarks, updateLast);
export const getBookmarkedMangaIds = async (): Promise<Set<string>> => repo.getBookmarkedMangaIds();
export const getMangaBookmarkedIds = async (): Promise<Set<string>> => repo.getMangaBookmarkedIds();
export const addBookmark = async (
  mangaId: string,
  chapterName: string,
  position: Position,
): Promise<Position[]> => repo.addBookmark(mangaId, chapterName, position);
export const removeBookmark = async (
  mangaId: string,
  chapterName: string,
  position: Position,
): Promise<Position[]> => repo.removeBookmark(mangaId, chapterName, position);
export const deleteManga = async (id: string): Promise<void> => repo.deleteManga(id);
export const clearLibrary = async (): Promise<void> => repo.clearLibrary();
export const resetProgress = async (): Promise<void> => repo.resetProgress();
export const toggleMangaBookmark = async (mangaId: string): Promise<boolean> =>
  repo.toggleMangaBookmark(mangaId);
export const markAllChapters = async (mangaId: string, read: boolean): Promise<void> =>
  repo.markAllChapters(mangaId, read);
export const getStoredSettings = async (): Promise<Settings | undefined> =>
  repo.getStoredSettings();
export const saveStoredSettings = async (settings: Settings): Promise<Settings> =>
  repo.saveStoredSettings(settings);
export const exportBackup = async (): Promise<string> =>
  repo.exportBackup ? repo.exportBackup() : Promise.resolve('');
export const restoreBackup = async (
  backup: { manga: Manga[]; settings: Settings } | string,
): Promise<Settings> => repo.restoreBackup(backup);
export const importBackupFromFile = async (): Promise<Settings | null> =>
  repo.importBackupFromFile ? repo.importBackupFromFile() : Promise.resolve(null);

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && 'message' in e) {
    return String((e as { message: unknown }).message);
  }
  return 'Unknown error occurred';
}

export async function fileFor(m: Manga, p: Page): Promise<File> {
  if (!p.path) throw new Error('Desktop page is missing path');
  assertPathLimits(p.path);
  if (m.localPath || desktopAPI.resolvePath) {
    const sep = m.localPath?.includes('\\') ? '\\' : '/';
    const fallbackPath = m.localPath
      ? `${m.localPath.replace(/[\\/]+$/, '')}${sep}${p.path.split('/').join(sep)}`
      : p.path;
    const resolvedPath = desktopAPI.resolvePath
      ? await desktopAPI.resolvePath(m.id, p.path, m.localPath)
      : fallbackPath;
    const buffer = await withinTime(
      desktopAPI.readFile(resolvedPath),
      limits.ioTimeoutMs,
      'Reading file',
    );
    if (!buffer) throw new Error(`Could not read desktop file at: ${resolvedPath}`);
    return new File([buffer], p.name || p.path.split('/').at(-1) || 'image.webp');
  }
  const f = sessionFiles.get(m.id)?.get(p.path);
  if (f) {
    return withinTime(
      f instanceof File ? Promise.resolve(f) : f.getFile(),
      limits.ioTimeoutMs,
      'Reading file',
    );
  }
  throw new Error('Desktop manga is missing localPath');
}

export async function access(
  manga: Pick<Manga, 'id' | 'localPath'>,
  request = false,
): Promise<boolean> {
  if (!manga) return false;
  if (sessionFiles.has(manga.id)) return true;

  const now = Date.now();
  if (!request) {
    const cached = accessCache.get(manga.id);
    if (cached && now < cached.expiresAt) {
      return cached.granted;
    }
    const inflight = accessInFlight.get(manga.id);
    if (inflight) return inflight;
  } else {
    accessInFlight.delete(manga.id);
  }

  const task = (async () => {
    try {
      const granted = desktopAPI.checkAccess
        ? await desktopAPI.checkAccess(manga.id, manga.localPath)
        : Boolean(manga.localPath);

      const finishNow = Date.now();
      accessCache.set(manga.id, {
        expiresAt: finishNow + ACCESS_CACHE_TTL_MS,
        timestamp: finishNow,
        granted,
      });
      return granted;
    } catch {
      const finishNow = Date.now();
      accessCache.set(manga.id, {
        expiresAt: finishNow + ACCESS_CACHE_TTL_MS,
        timestamp: finishNow,
        granted: false,
      });
      return false;
    } finally {
      accessInFlight.delete(manga.id);
    }
  })();

  if (!request) {
    accessInFlight.set(manga.id, task);
  }
  return task;
}
