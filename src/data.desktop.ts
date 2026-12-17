export * from './data.shared';

export { matchingPosition, validateBackup, parseSettings } from './desktop/validation';

export {
  summary,
  listLibrary,
  getManga,
  getCover,
  rebuildThumbnails,
  saveManga,
  saveProgress,
  getBookmarkedMangaIds,
  getMangaBookmarkedIds,
  addBookmark,
  removeBookmark,
  setBookmarkNote,
  deleteManga,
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
  access,
  sessionFiles,
} from './desktop/storageClient';

export { getManga as getMangaForBookmarks } from './desktop/storageClient';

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
  type ScanOptions,
} from './desktop/importScanClient';
