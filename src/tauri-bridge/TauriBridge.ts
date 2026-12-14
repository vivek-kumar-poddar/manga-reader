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
  stageComicArchive = tauriIndexing.stageComicArchive;
  discoverLibrary = tauriFs.discoverLibrary;
  naturalSortPaths = tauriFs.naturalSortPaths;
  resolvePath = tauriFs.resolvePath;
  checkAccess = tauriFs.checkAccess;
  checkLibraryAccess = tauriFs.checkLibraryAccess;
  cancelScan = tauriFs.cancelScan;
  readFile = tauriFs.readFile;
  storageCheckAccess = tauriFs.storageCheckAccess;
  storageReadMangaPage = tauriFs.storageReadMangaPage;
  convertFileSrc = tauriFs.convertFileSrc;

  // Images & dimensions
  getImageDimensions = tauriImages.getImageDimensions;
  saveThumbnail = tauriImages.saveThumbnail;
  getThumbnailUrl = tauriImages.getThumbnailUrl;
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
  sqliteGetLibraryView = tauriDb.sqliteGetLibraryView;
  sqliteGetManga = tauriDb.sqliteGetManga;
  sqliteGetMangaDetails = tauriDb.sqliteGetMangaDetails;
  sqliteOpenReader = tauriDb.sqliteOpenReader;
  sqliteSaveManga = tauriDb.sqliteSaveManga;
  sqliteUpdatePageDimensions = tauriDb.sqliteUpdatePageDimensions;
  sqliteSaveProgress = tauriDb.sqliteSaveProgress;
  sqliteAddBookmark = tauriDb.sqliteAddBookmark;
  sqliteRemoveBookmark = tauriDb.sqliteRemoveBookmark;
  sqliteSetBookmarkNote = tauriDb.sqliteSetBookmarkNote;
  sqliteGetBookmarkedMangaIds = tauriDb.sqliteGetBookmarkedMangaIds;
  getBookmarkCards = tauriDb.getBookmarkCards;
  sqliteDeleteManga = tauriDb.sqliteDeleteManga;
  sqliteClearLibrary = tauriDb.sqliteClearLibrary;
  repoDeleteManga = tauriDb.repoDeleteManga;
  repoClearLibrary = tauriDb.repoClearLibrary;
  repoMigrateLegacyLibrary = tauriDb.repoMigrateLegacyLibrary;
  sqliteResetProgress = tauriDb.sqliteResetProgress;
  sqliteToggleMangaBookmark = tauriDb.sqliteToggleMangaBookmark;
  sqliteMarkAllChapters = tauriDb.sqliteMarkAllChapters;
  sqliteGetSettings = tauriDb.sqliteGetSettings;
  sqliteSaveSettings = tauriDb.sqliteSaveSettings;
  storageListLibrary = tauriDb.storageListLibrary;
  storageGetBookmarkedMangaIds = tauriDb.storageGetBookmarkedMangaIds;
  storageGetSettings = tauriDb.storageGetSettings;
  storageSaveSettings = tauriDb.storageSaveSettings;
  exportBackup = tauriDb.exportBackup;
  restoreBackup = tauriDb.restoreBackup;
  validateBackup = tauriDb.validateBackup;

  // Indexing & background tasks
  indexTitle = tauriIndexing.indexTitle;
  prepareChapter = tauriIndexing.prepareChapter;
  planDesktopImport = tauriIndexing.planDesktopImport;
  runDesktopImport = tauriIndexing.runDesktopImport;
  discardDesktopDiscovery = tauriIndexing.discardDesktopDiscovery;
  discoverDesktopSource = tauriIndexing.discoverDesktopSource;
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
  exportBackupToFile = tauriApp.exportBackupToFile;
  importBackupFromFile = tauriApp.importBackupFromFile;
  recordDiagnostic = tauriApp.recordDiagnostic;
  getDiagnostics = tauriApp.getDiagnostics;
  computeOffsets = tauriApp.computeOffsets;
  getWindowRange = tauriApp.getWindowRange;
  sortLibraryEntries = tauriApp.sortLibraryEntries;
}
