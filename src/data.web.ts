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

export { matchingPosition, validateBackup, parseSettings } from './web/validation';

export {
  summary,
  listLibrary,
  getManga,
  getMangaForBookmarks,
  getCover,
  saveManga,
  saveProgress,
  getBookmarkedMangaIds,
  getMangaBookmarkedIds,
  addBookmark,
  removeBookmark,
  setBookmarkNote,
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
} from './web/storage';

export { clearImageQueue } from './imageQueue';
export { clearObjectUrlPool } from './objectUrlPool';

export {
  ignored,
  fromDesktopFolder,
  fromFiles,
  fromHandle,
  droppedSources,
  splitSource,
  chapterGroups,
  chapterPreviews,
  indexSource,
  rebuildThumbnails,
  prepareChapter,
  discardScan,
  warmSources,
  stopBackground,
  scheduleBackground,
  type Issue,
  type ScanState,
  type ScanOptions,
  type PrepareChapterOptions,
  type ChapterPreview,
  type Source,
} from './web/importScan';

export { resumeBackground, refreshFolder } from './web/folderRefresh';
