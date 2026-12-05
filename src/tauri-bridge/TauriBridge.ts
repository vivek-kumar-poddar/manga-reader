import type { DesktopAPI } from './types';
import { getPageImageUrl, getCoverImageUrl } from './urls';
import * as tauriFs from './tauriFs';
import * as tauriImages from './tauriImages';
import * as tauriDb from './tauriDb';
import * as tauriIndexing from './tauriIndexing';
import * as tauriApp from './tauriApp';

export class TauriDesktopBridge implements DesktopAPI {
  readonly isDesktop = true;
  readonly isTauri = true;

  // File system & directories
  selectFolder = tauriFs.selectFolder;
  listFolder = tauriFs.listFolder;
  discoverLibrary = tauriFs.discoverLibrary;
  naturalSortPaths = tauriFs.naturalSortPaths;
  resolvePath = tauriFs.resolvePath;
  checkAccess = tauriFs.checkAccess;
  cancelScan = tauriFs.cancelScan;
  readFile = tauriFs.readFile;
  isSamePath = tauriFs.isSamePath;
  convertFileSrc = tauriFs.convertFileSrc;

  // Images & dimensions
  getImageDimensions = tauriImages.getImageDimensions;
  getHeaderDimensions = tauriImages.getHeaderDimensions;
  decodeImageDimensions = tauriImages.decodeImageDimensions;
  generateThumbnailFromBytes = tauriImages.generateThumbnailFromBytes;
  downscaleImageBytes = tauriImages.downscaleImageBytes;
  saveThumbnail = tauriImages.saveThumbnail;
  getThumbnailUrl = tauriImages.getThumbnailUrl;
  generateThumbnail = tauriImages.generateThumbnail;
  generateImageVariant = tauriImages.generateImageVariant;
  getThumbnail = tauriImages.getThumbnail;
  deleteThumbnail = tauriImages.deleteThumbnail;
  clearThumbnails = tauriImages.clearThumbnails;

  // URLs
  getPageImageUrl = getPageImageUrl;
  getCoverImageUrl = getCoverImageUrl;

  // Database (SQLite) & backup
  isLibraryMigrated = tauriDb.isLibraryMigrated;
  importLegacyLibrary = tauriDb.importLegacyLibrary;
  sqliteListLibrary = tauriDb.sqliteListLibrary;
  sqliteGetManga = tauriDb.sqliteGetManga;
  sqliteSaveManga = tauriDb.sqliteSaveManga;
  sqliteSaveProgress = tauriDb.sqliteSaveProgress;
  sqliteAddBookmark = tauriDb.sqliteAddBookmark;
  sqliteRemoveBookmark = tauriDb.sqliteRemoveBookmark;
  sqliteGetBookmarkedMangaIds = tauriDb.sqliteGetBookmarkedMangaIds;
  getBookmarkCards = tauriDb.getBookmarkCards;
  sqliteDeleteManga = tauriDb.sqliteDeleteManga;
  sqliteClearLibrary = tauriDb.sqliteClearLibrary;
  sqliteResetProgress = tauriDb.sqliteResetProgress;
  sqliteToggleMangaBookmark = tauriDb.sqliteToggleMangaBookmark;
  sqliteMarkAllChapters = tauriDb.sqliteMarkAllChapters;
  sqliteGetSettings = tauriDb.sqliteGetSettings;
  sqliteSaveSettings = tauriDb.sqliteSaveSettings;
  exportBackup = tauriDb.exportBackup;
  restoreBackup = tauriDb.restoreBackup;
  validateBackup = tauriDb.validateBackup;

  // Indexing & background tasks
  indexTitle = tauriIndexing.indexTitle;
  prepareChapter = tauriIndexing.prepareChapter;
  scheduleBackground = tauriIndexing.scheduleBackground;
  stopBackground = tauriIndexing.stopBackground;
  stopAllBackground = tauriIndexing.stopAllBackground;
  resumeBackground = tauriIndexing.resumeBackground;

  // Window, config, diagnostics & updater
  setProgressBar = tauriApp.setProgressBar;
  showMainWindow = tauriApp.showMainWindow;
  recordOpenedRoot = tauriApp.recordOpenedRoot;
  onDragDrop = tauriApp.onDragDrop;
  checkForUpdate = tauriApp.checkForUpdate;
  installUpdate = tauriApp.installUpdate;
  getStorageStats = tauriApp.getStorageStats;
  saveFileDialog = tauriApp.saveFileDialog;
  recordDiagnostic = tauriApp.recordDiagnostic;
  getDiagnostics = tauriApp.getDiagnostics;
  computeOffsets = tauriApp.computeOffsets;
  getWindowRange = tauriApp.getWindowRange;
  sortLibraryEntries = tauriApp.sortLibraryEntries;
}
