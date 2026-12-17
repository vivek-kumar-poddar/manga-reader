export * from './data.shared';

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
} from './web/storage';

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
  type ScanOptions,
} from './web/importScan';

export { resumeBackground, refreshFolder } from './web/folderRefresh';
