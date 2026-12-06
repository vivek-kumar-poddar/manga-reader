import type { LibraryRepo, Manga, Settings } from '../model';
import { desktopAPI } from '../tauriBridge';

export type LegacyReadResult =
  | { status: 'unavailable' }
  | { status: 'empty' }
  | { status: 'failed'; error: Error }
  | { status: 'data'; titles: unknown[]; settings?: unknown };

export async function readLegacyIndexedDB(): Promise<LegacyReadResult> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return { status: 'unavailable' };
  }

  return new Promise<LegacyReadResult>((resolve) => {
    let settled = false;
    const settle = (result: LegacyReadResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let existed = true;
    let req: IDBOpenDBRequest;
    try {
      req = window.indexedDB.open('manga-reader');
    } catch (err) {
      return settle({
        status: 'failed',
        error: err instanceof Error ? err : new Error(String(err)),
      });
    }

    req.onupgradeneeded = (event) => {
      if (event.oldVersion === 0) {
        existed = false;
        try {
          req.transaction?.abort();
        } catch {}
      }
    };

    req.onerror = () => {
      if (!existed) {
        return settle({ status: 'empty' });
      }
      return settle({
        status: 'failed',
        error: req.error ?? new Error('IndexedDB open error'),
      });
    };

    req.onsuccess = () => {
      const db = req.result;
      try {
        if (!db.objectStoreNames.contains('manga')) {
          db.close();
          return settle({ status: 'empty' });
        }

        const storeNames = ['manga'];
        if (db.objectStoreNames.contains('settings')) {
          storeNames.push('settings');
        }
        if (db.objectStoreNames.contains('progress')) {
          storeNames.push('progress');
        }

        const tx = db.transaction(storeNames, 'readonly');
        const mangaReq = tx.objectStore('manga').getAll();
        const settingsReq = db.objectStoreNames.contains('settings')
          ? tx.objectStore('settings').get('global')
          : null;
        const progressReq = db.objectStoreNames.contains('progress')
          ? tx.objectStore('progress').getAll()
          : null;

        tx.oncomplete = () => {
          db.close();
          try {
            const rawManga = (mangaReq.result || []) as Manga[];
            const settings = settingsReq?.result;
            const rawProgress = (progressReq?.result || []) as Array<{
              mangaId?: string;
              chapter?: string;
              read?: boolean;
              position?: Manga['chapters'][number]['position'];
              bookmarks?: Manga['chapters'][number]['bookmarks'];
            }>;

            const progressByManga = new Map<string, Map<string, (typeof rawProgress)[number]>>();
            for (const p of rawProgress) {
              if (p && p.mangaId && p.chapter) {
                let m = progressByManga.get(p.mangaId);
                if (!m) {
                  m = new Map();
                  progressByManga.set(p.mangaId, m);
                }
                m.set(p.chapter, p);
              }
            }

            const titles: unknown[] = [];
            for (const item of rawManga) {
              if (!item || typeof item !== 'object') continue;
              const mangaProgress = progressByManga.get(item.id);
              if (mangaProgress && Array.isArray(item.chapters)) {
                for (const ch of item.chapters) {
                  const prog = mangaProgress.get(ch.name);
                  if (prog) {
                    if (prog.read !== undefined) ch.read = prog.read;
                    if (prog.position) ch.position = prog.position;
                    if (prog.bookmarks) ch.bookmarks = prog.bookmarks;
                  }
                }
              }
              titles.push(item);
            }

            if (titles.length === 0 && !settings) {
              return settle({ status: 'empty' });
            }
            return settle({ status: 'data', titles, settings });
          } catch (processErr) {
            return settle({
              status: 'failed',
              error: processErr instanceof Error ? processErr : new Error(String(processErr)),
            });
          }
        };

        const failTx = (fallbackMsg: string) => {
          try {
            db.close();
          } catch {}
          return settle({
            status: 'failed',
            error: tx.error ?? new Error(fallbackMsg),
          });
        };

        tx.onerror = () => failTx('IndexedDB transaction error');
        tx.onabort = () => failTx('IndexedDB transaction aborted');
      } catch (err) {
        try {
          db.close();
        } catch {}
        return settle({
          status: 'failed',
          error: err instanceof Error ? err : new Error(String(err)),
        });
      }
    };
  });
}

export async function ensureLibraryMigrated(idbRepo?: LibraryRepo): Promise<boolean> {
  if (!desktopAPI.isDesktop || !desktopAPI.isLibraryMigrated) {
    return false;
  }
  const alreadyMigrated = await desktopAPI.isLibraryMigrated();
  if (alreadyMigrated) {
    return true;
  }

  let titles: unknown[] = [];
  let settings: Settings | unknown;

  if (idbRepo) {
    try {
      titles = await idbRepo.allManga();
      settings = await idbRepo.getStoredSettings();
    } catch (err) {
      throw new Error(
        `Failed to read from provided migration repo: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  } else {
    const legacyResult = await readLegacyIndexedDB();
    if (legacyResult.status === 'failed') {
      throw new Error(`Legacy IndexedDB migration read failed: ${legacyResult.error.message}`);
    }
    if (legacyResult.status === 'unavailable') {
      console.warn(
        '[ensureLibraryMigrated] IndexedDB unavailable in environment; skipping legacy migration',
      );
      return false;
    }
    if (legacyResult.status === 'data') {
      titles = legacyResult.titles;
      settings = legacyResult.settings;
    }
  }

  if (!desktopAPI.repoMigrateLegacyLibrary) {
    throw new Error('desktopAPI.repoMigrateLegacyLibrary is required on desktop');
  }
  const ok = await desktopAPI.repoMigrateLegacyLibrary({ titles, settings });
  if (!ok) {
    throw new Error('SQLite legacy library import failed');
  }

  return true;
}
