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

export {
  matchingPosition,
  validateBackup,
  ValidationError,
  parsePosition,
  parseSettings,
  parseManga,
  parseSummary,
  validateRelativePath,
  validateBackupAsync,
} from './tauriBridge';

export {
  summary,
  listLibrary,
  invalidateSummaryCache,
  invalidateBookmarkCache,
  getManga,
  getCover,
  allManga,
  saveManga,
  saveProgress,
  getBookmarkedMangaIds,
  getMangaBookmarkedIds,
  addBookmark,
  removeBookmark,
  syncChannel,
  broadcastSync,
  onStorageSync,
  type StorageSyncMessage,
  deleteManga,
  onMangaDelete,
  clearLibrary,
  exportBackup,
  restoreBackup,
  resetProgress,
  toggleMangaBookmark,
  markAllChapters,
  getStoredSettings,
  saveStoredSettings,
  ensureLibraryMigrated,
  repo,
  setRepo,
  getRepo,
  type LibraryRepo,
  TauriSqliteLibraryRepo,
  errorMessage,
  fileFor,
  dirHandleCache,
  clearDirHandleCache,
  accessCache,
  clearAccessCache,
  ACCESS_CACHE_TTL_MS,
  access,
  sessionFiles,
  type AccessCacheEntry,
  type SaveProgressResult,
  type SourceFile,
} from './desktop/storage';

export { dimensions, thumbnail, imageFile, downscaleImage } from './tauriBridge';
export {
  enqueueImage,
  clearImageQueue,
  reprioritizeImage,
  ImageQueue,
  defaultImageQueue,
} from './imageQueue';
export {
  getObjectUrl,
  storeObjectUrl,
  retainObjectUrl,
  releaseObjectUrl,
  clearObjectUrlPool,
  ObjectUrlPool,
  defaultObjectUrlPool,
} from './objectUrlPool';

export { normalizePath } from './paths';

export { getPageImageUrl, getCoverImageUrl, type PageImageResourceOptions } from './tauriBridge';
export { stopBackground, scheduleBackground, resumeBackground } from './tauriBridge';

export {
  DesktopHandle,
  naturalOrder,
  naturalSortPaths,
  ignored,
  fromDesktopFolder,
  fromFiles,
  fromHandle,
  droppedSources,
  splitSource,
  chapterGroups,
  chapterPreviews,
  indexSource,
  prepareChapter,
  discardScan,
  warmSources,
  type Issue,
  type ScanState,
  type ScanOptions,
  type PrepareChapterOptions,
  type ChapterPreview,
  type Source,
} from './web/importScan';
