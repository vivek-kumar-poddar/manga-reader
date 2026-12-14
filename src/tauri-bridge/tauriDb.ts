import { invokeCommand } from './runtime';
import type { Manga, Summary, Position, Settings } from '../model';
import type {
  BookmarkCardsQuery,
  BookmarkCardsResult,
  LibraryViewDto,
  MangaDetailsDto,
  OpenReaderRequest,
  OpenReaderResponse,
  PageDimensionUpdate,
  SaveMangaResult,
} from './types';

export async function isLibraryMigrated(): Promise<boolean> {
  try {
    return await invokeCommand('is_library_migrated');
  } catch (err) {
    console.warn('Tauri isLibraryMigrated failed:', err);
    return false;
  }
}

export async function importLegacyLibrary(payload: unknown): Promise<boolean> {
  try {
    return await invokeCommand('import_legacy_library', { payload });
  } catch (err) {
    console.warn('Tauri importLegacyLibrary failed:', err);
    return false;
  }
}

export async function sqliteListLibrary(): Promise<Summary[]> {
  try {
    const records = await invokeCommand('sqlite_list_library');
    return Array.isArray(records) ? records : [];
  } catch (err) {
    console.warn('Tauri sqliteListLibrary failed:', err);
    return [];
  }
}

export async function sqliteGetLibraryView(
  shelfSort?: Settings['shelfSort'],
): Promise<LibraryViewDto> {
  return await invokeCommand('sqlite_get_library_view', { shelfSort });
}

export async function sqliteGetManga(id: string): Promise<Manga | undefined> {
  try {
    const record = await invokeCommand('sqlite_get_manga', { id });
    return record ?? undefined;
  } catch (err) {
    console.warn('Tauri sqliteGetManga failed for', id, err);
    return undefined;
  }
}

export async function sqliteGetMangaDetails(id: string): Promise<MangaDetailsDto | undefined> {
  try {
    const record = await invokeCommand('sqlite_get_manga_details', { id });
    return record ?? undefined;
  } catch (err) {
    console.warn('Tauri sqliteGetMangaDetails failed for', id, err);
    return undefined;
  }
}

export async function sqliteOpenReader(
  request: OpenReaderRequest,
): Promise<OpenReaderResponse | undefined> {
  try {
    const res = await invokeCommand('sqlite_open_reader', { request });
    return res ?? undefined;
  } catch (err) {
    console.warn('Tauri sqliteOpenReader failed:', err);
    return undefined;
  }
}

export async function sqliteSaveManga(manga: Manga): Promise<SaveMangaResult> {
  return await invokeCommand('sqlite_save_manga', { manga });
}

export async function sqliteUpdatePageDimensions(
  mangaId: string,
  chapterIndex: number,
  updates: PageDimensionUpdate[],
): Promise<number> {
  return await invokeCommand('sqlite_update_page_dimensions', {
    mangaId,
    chapterIndex,
    updates,
  });
}

export async function sqliteSaveProgress(params: {
  mangaId: string;
  chapterIndex: number;
  position: Position;
  read: boolean;
  bookmarks?: Position[];
  updateLast: boolean;
  expectedRevision?: number;
  expectedUpdatedAt?: number;
}): Promise<'saved' | 'stale' | 'missing'> {
  const res = await invokeCommand('sqlite_save_progress', {
    mangaId: params.mangaId,
    chapterIndex: params.chapterIndex,
    position: params.position,
    read: params.read,
    bookmarks: params.bookmarks,
    updateLast: params.updateLast,
    expectedRevision: params.expectedRevision,
    expectedUpdatedAt: params.expectedUpdatedAt,
  });
  return res as 'saved' | 'stale' | 'missing';
}

export async function sqliteAddBookmark(params: {
  mangaId: string;
  chapterName: string;
  position: Position;
}): Promise<Position[]> {
  return await invokeCommand('sqlite_add_bookmark', {
    mangaId: params.mangaId,
    chapterName: params.chapterName,
    position: params.position,
  });
}

export async function sqliteRemoveBookmark(params: {
  mangaId: string;
  chapterName: string;
  position: Position;
}): Promise<Position[]> {
  return await invokeCommand('sqlite_remove_bookmark', {
    mangaId: params.mangaId,
    chapterName: params.chapterName,
    position: params.position,
  });
}

export async function sqliteSetBookmarkNote(params: {
  mangaId: string;
  chapterName: string;
  position: Position;
}): Promise<void> {
  await invokeCommand('sqlite_set_bookmark_note', params);
}

export async function sqliteGetBookmarkedMangaIds(): Promise<{
  allBookmarkedIds: string[];
  mangaBookmarkedIds: string[];
}> {
  try {
    const res = await invokeCommand('sqlite_get_bookmarked_manga_ids');
    return {
      allBookmarkedIds: res
        ? (res as any).allBookmarked || (res as any).allBookmarkedIds || []
        : [],
      mangaBookmarkedIds: res
        ? (res as any).mangaBookmarked || (res as any).mangaBookmarkedIds || []
        : [],
    };
  } catch (err) {
    console.warn('Tauri sqliteGetBookmarkedMangaIds failed:', err);
    return { allBookmarkedIds: [], mangaBookmarkedIds: [] };
  }
}

export async function getBookmarkCards(
  query: BookmarkCardsQuery = {},
): Promise<BookmarkCardsResult> {
  try {
    return await invokeCommand('get_bookmark_cards', { query });
  } catch (err) {
    console.warn('Tauri getBookmarkCards failed, falling back to empty:', err);
    return { cards: [], total: 0 };
  }
}

export async function sqliteDeleteManga(id: string): Promise<void> {
  await invokeCommand('sqlite_delete_manga', { id });
}

export async function sqliteClearLibrary(): Promise<void> {
  await invokeCommand('sqlite_clear_library');
}

export async function repoDeleteManga(id: string): Promise<void> {
  await invokeCommand('repo_delete_manga', { id });
}

export async function repoClearLibrary(): Promise<void> {
  await invokeCommand('repo_clear_library');
}

export async function repoMigrateLegacyLibrary(payload: {
  titles: unknown[];
  settings?: unknown;
}): Promise<boolean> {
  return await invokeCommand('repo_migrate_legacy_library', { payload });
}

export async function sqliteResetProgress(): Promise<void> {
  await invokeCommand('sqlite_reset_progress');
}

export async function sqliteToggleMangaBookmark(mangaId: string): Promise<boolean> {
  return await invokeCommand('sqlite_toggle_manga_bookmark', { mangaId });
}

export async function sqliteMarkAllChapters(mangaId: string, read: boolean): Promise<void> {
  await invokeCommand('sqlite_mark_all_chapters', { mangaId, read });
}

export async function sqliteGetSettings(): Promise<Settings | undefined> {
  try {
    const record = await invokeCommand('sqlite_get_settings');
    return record ?? undefined;
  } catch (err) {
    console.warn('Tauri sqliteGetSettings failed:', err);
    return undefined;
  }
}

export async function sqliteSaveSettings(settings: Settings): Promise<Settings> {
  await invokeCommand('sqlite_save_settings', { settings });
  return settings;
}

export async function storageListLibrary(): Promise<Summary[]> {
  try {
    const records = await invokeCommand('storage_list_library');
    return Array.isArray(records) ? records : [];
  } catch (err) {
    console.warn('Tauri storageListLibrary failed:', err);
    return [];
  }
}

export async function storageGetBookmarkedMangaIds(): Promise<{
  allBookmarkedIds: string[];
  mangaBookmarkedIds: string[];
}> {
  try {
    const res = await invokeCommand('storage_get_bookmarked_manga_ids');
    return {
      allBookmarkedIds: res?.allBookmarkedIds ?? [],
      mangaBookmarkedIds: res?.mangaBookmarkedIds ?? [],
    };
  } catch (err) {
    console.warn('Tauri storageGetBookmarkedMangaIds failed:', err);
    return { allBookmarkedIds: [], mangaBookmarkedIds: [] };
  }
}

export async function storageGetSettings(): Promise<Settings | undefined> {
  try {
    const record = await invokeCommand('storage_get_settings');
    return record ?? undefined;
  } catch (err) {
    console.warn('Tauri storageGetSettings failed:', err);
    return undefined;
  }
}

export async function storageSaveSettings(settings: Settings): Promise<Settings> {
  return await invokeCommand('storage_save_settings', { settings });
}

export async function exportBackup(): Promise<string> {
  return await invokeCommand('export_library_backup');
}

export async function restoreBackup(backupJson: string): Promise<Settings> {
  return (await invokeCommand('restore_library_backup', { backupJson })) as any;
}

export async function validateBackup(backupJson: string): Promise<unknown> {
  return await invokeCommand('validate_library_backup', { backupJson });
}
