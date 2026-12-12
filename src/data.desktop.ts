export { defaults } from './model';
export type {
  Directory,
  Page,
  Position,
  Chapter,
  Manga,
  Summary,
  Progress,
  Settings,
} from './model';

export { matchingPosition, validateBackup, parseSettings } from './desktop/validation';

export {
  summary,
  listLibrary,
  getManga,
  getCover,
  saveManga,
  saveProgress,
  getBookmarkedMangaIds,
  getMangaBookmarkedIds,
  addBookmark,
  removeBookmark,
  broadcastSync,
  deleteManga,
  onMangaDelete,
  clearLibrary,
  exportBackup,
  exportBackupBlob,
  restoreBackup,
  importBackupFromFile,
  resetProgress,
  toggleMangaBookmark,
  markAllChapters,
  getStoredSettings,
  saveStoredSettings,
  ensureLibraryMigrated,
  errorMessage,
  fileFor,
  clearDirHandleCache,
  accessCache,
  getAccessCacheEntry,
  setAccessCacheEntry,
  pruneExpiredAccessCache,
  ACCESS_CACHE_TTL_MS,
  ACCESS_CACHE_MAX_ENTRIES,
  access,
  sessionFiles,
  type SaveProgressResult,
} from './desktop/storageClient';

export { clearImageQueue } from './imageQueue';
export { getManga as getMangaForBookmarks } from './desktop/storageClient';
export { clearObjectUrlPool } from './objectUrlPool';

export {
  fromDesktopFolder,
  fromFiles,
  fromHandle,
  droppedSources,
  splitSource,
  chapterGroups,
  chapterPreviews,
  prepareChapter,
  discardScan,
  warmSources,
  stopBackground,
  scheduleBackground,
  resumeBackground,
  refreshFolder,
  type Issue,
  type ScanState,
  type ScanOptions,
  type PrepareChapterOptions,
  type ChapterPreview,
  type Source,
} from './desktop/importScanClient';
