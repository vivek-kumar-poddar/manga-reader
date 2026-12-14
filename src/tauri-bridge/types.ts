import type { Channel } from '@tauri-apps/api/core';
import type { OpdsBook, OpdsConnection } from '../opds/catalog';
import type {
  Manga,
  Summary,
  Position,
  Settings,
  Page,
  PageOffset,
  GeometryOptions,
  WindowRange,
} from '../model';

export interface DiscoveredPage {
  name: string;
  relativePath: string;
  absolutePath: string;
  width?: number | null;
  height?: number | null;
  size: number;
  modified: number;
}

export interface DiscoveredChapter {
  name: string;
  pages: DiscoveredPage[];
}

export interface DiscoveredTitle {
  title: string;
  rootPath: string;
  chapters: DiscoveredChapter[];
  totalImages: number;
  coverPath?: string;
}

export interface LibraryDiscovery {
  rootPath: string;
  titles: DiscoveredTitle[];
  totalFiles: number;
}

export interface ScanProgress {
  scanId?: string;
  done: number;
  total: number;
}

export interface ListFolderOptions {
  scanId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
}

export interface IndexScanProgress {
  phase: string;
  done: number;
  total: number;
  title: string;
}

export interface IndexTitleDto {
  id: string;
  title: string;
  slug: string;
  localPath: string;
  lastChapter: number;
  addedAt: number;
  updatedAt: number;
  revision: number;
  sort: string;
  chapterCount?: number;
  pageCount?: number;
  hasPendingDimensions?: boolean;
  chapters: Array<{
    name: string;
    read: boolean;
    position?: Position;
    bookmarks: Position[];
    pages: Array<{
      name: string;
      path: string;
      width: number;
      height: number;
      size?: number;
      modified?: number;
      dimensionsPending: boolean;
    }>;
  }>;
  coverPath?: string;
  issues: Array<{ path: string; reason: string }>;
  reused: number;
}

export interface PrepareChapterDto {
  pages: Array<{
    name: string;
    path: string;
    width: number;
    height: number;
    size?: number;
    modified?: number;
    dimensionsPending: boolean;
  }>;
  updated: boolean;
  updatedAt: number;
  revision: number;
  issues: Array<{ path: string; reason: string }>;
}

export interface ChapterPreviewDto {
  name: string;
  pageCount: number;
}

export interface PlannedDesktopTitleDto {
  title: string;
  localPath: string;
  candidateCount: number;
  chapters: ChapterPreviewDto[];
  coverPath?: string | null;
  targetId?: string | null;
  targetTitle?: string | null;
  sort: string;
  duplicateFolder: boolean;
  contentMismatch: boolean;
  titleMismatch: boolean;
  issues: Array<{ path: string; reason: string }>;
}

export interface DesktopImportPlanResponse {
  rootPath: string;
  plans: PlannedDesktopTitleDto[];
}

export interface DesktopSourceDiscoveryDto {
  title: string;
  localPath: string;
  candidateCount: number;
  chapters: ChapterPreviewDto[];
}

export interface DesktopImportPlanInput {
  addSeparately?: boolean;
  localPath: string;
  title?: string;
  targetId?: string;
  sort?: 'natural' | 'name' | 'reverse';
  preIssues?: Array<{ path: string; reason: string }>;
}

export interface ImportedTitleSummaryDto {
  id: string;
  title: string;
  slug: string;
  localPath: string;
  updatedAt: number;
  chapterCount: number;
  pageCount: number;
  reused: number;
  hasPendingDimensions: boolean;
}

export interface BatchImportRetryPlanDto {
  planIndex: number;
  targetId?: string | null;
}

export interface BatchImportReportDto {
  titles: ImportedTitleSummaryDto[];
  count: number;
  reused: number;
  issues: Array<{ path: string; reason: string }>;
  issueCount?: number;
  reportRid?: number;
  retryPlans: BatchImportRetryPlanDto[];
  cancelled: boolean;
}

export interface IndexTitleOptions {
  hardRefresh?: boolean;
  sort?: 'natural' | 'name' | 'reverse';
  previous?: Manga;
  targetId?: string;
  warmChapters?: number;
  jobId?: string;
  title?: string;
  signal?: AbortSignal;
}

export interface MangaDetailsChapterDto {
  id?: string;
  name: string;
  index: number;
  pageCount: number;
  read: boolean;
  currentPage?: number;
}

export interface MangaDetailsDto {
  id: string;
  slug?: string;
  title: string;
  localPath?: string;
  lastChapter: number;
  addedAt: number;
  updatedAt: number;
  revision?: number;
  sort?: string;
  totalPages: number;
  chapters: MangaDetailsChapterDto[];
}

export interface LibraryViewDto {
  sortedIds: string[];
  mangaBookmarkedIds: string[];
  inaccessibleIds: string[];
}

export interface OpenReaderRequest {
  mangaId?: string;
  slug?: string;
  chapterSegment?: string;
  queryChapter?: number;
  queryPage?: number;
  queryOffset?: number;
  chapterScoped?: boolean;
}

export interface OpenReaderResponse {
  manga: Manga;
  chapterIndex: number;
  accessible: boolean;
  chapterManifest?: ReaderChapterSummary[];
}

export interface ReaderChapterSummary {
  pageCount: number;
  hasPendingDimensions: boolean;
}

export interface PageDimensionUpdate {
  pageIndex: number;
  width: number;
  height: number;
}

export interface SaveMangaResult {
  slug: string;
  revision: number;
  updatedAt: number;
}

export interface BookmarkCardsQuery {
  search?: string;
  titleRanks?: Record<string, number>;
  tab?: 'all' | 'manga' | 'individual' | string;
  sort?: 'newest' | 'oldest' | 'title-asc' | 'title-desc' | 'chapter' | string;
  limit?: number;
  offset?: number;
}

export interface BookmarkCardDto {
  note?: string | null;
  mangaId: string;
  mangaTitle: string;
  mangaSlug: string;
  localPath?: string;
  updatedAt: number;
  chapterIdx: number;
  chapterName: string;
  page: number;
  pagePath?: string;
  fraction: number;
  mangaBookmark: boolean;
  timestamp: number;
}

export interface BookmarkCardsResult {
  cards: BookmarkCardDto[];
  total: number;
  allCount?: number;
  mangaCount?: number;
}

export interface CachedImageResult {
  path: string;
  url: string;
  isPlaceholder?: boolean;
  status?: string;
  error?: string;
}

export interface PageImageResourceOptions {
  mangaId: string;
  pagePath: string;
  version?: string | number;
  transform?: 'full' | 'raw' | 'low' | 'preview' | 'thumb' | string;
  localPath?: string;
}

export interface StorageStats {
  db_bytes: number;
  cache_bytes: number;
  total_bytes: number;
}

export interface FsErrorPayload {
  code: 'NotFound' | 'TooLarge' | 'ForbiddenExt' | 'PathNotAllowed' | 'Cancelled' | 'Io';
  message?: string;
}

export interface DbErrorPayload {
  code:
    | 'Sqlite'
    | 'Migration'
    | 'Lock'
    | 'Validation'
    | 'NotFound'
    | 'Conflict'
    | 'Task'
    | 'Io'
    | 'Serialization';
  message?: string;
}

export type TauriErrorPayload =
  FsErrorPayload | DbErrorPayload | { code: 'Unknown'; message: string };

export interface DiagnosticInputPayload {
  operation: 'import' | 'cover' | 'background' | 'storage' | 'update' | 'reader';
  level: 'info' | 'warn' | 'error';
  message: string;
  code?: string;
  safeIdentifier?: string;
  retryable?: boolean;
  durationMs?: number;
}

export interface DiagnosticRecordPayload extends DiagnosticInputPayload {
  id: string;
  timestamp: number;
}

export interface SortableSummary {
  id: string;
  title: string;
  addedAt: number;
  updatedAt: number;
  chaptersRead: number;
  chapterCount: number;
}

export interface TauriCommands {
  select_folder: { args: Record<string, never>; return: string | null };
  stage_comic_archive: {
    args: { archivePath?: string; jobId?: string; onProgress: Channel<IndexScanProgress> };
    return: string | null;
  };
  read_opds_resource: {
    args: { connection: OpdsConnection; href: string; resource: 'catalog' | 'page'; jobId: string };
    return: ArrayBuffer | number[] | Uint8Array;
  };
  stage_opds_book: {
    args: {
      connection: OpdsConnection;
      book: OpdsBook;
      jobId: string;
      onProgress: Channel<IndexScanProgress>;
    };
    return: string;
  };
  read_file: { args: { absolutePath: string }; return: ArrayBuffer | number[] | Uint8Array };
  get_image_dimensions: { args: { absolutePath: string }; return: [number, number] | null };
  cancel_scan: { args: { scanId: string }; return: boolean };
  natural_sort_paths: { args: { paths: string[] }; return: string[] };
  resolve_manga_path: {
    args: { mangaId?: string; relativePath: string; localPath?: string };
    return: string;
  };
  check_access: {
    args: { mangaId?: string; localPath?: string };
    return: boolean;
  };
  check_library_access: {
    args: { mangaIds?: string[] };
    return: string[];
  };
  discover_library: {
    args: { folderPath: string; scanId?: string };
    return: LibraryDiscovery | null;
  };
  set_progress_bar: { args: { progress: number }; return: void };
  show_main_window: { args: Record<string, never>; return: void };
  save_thumbnail: { args: Uint8Array | ArrayBuffer; return: void };
  read_thumbnail: { args: { id: string }; return: ArrayBuffer | number[] | Uint8Array };
  get_thumbnail_url: { args: { id: string; size?: number | null }; return: string | null };
  delete_thumbnail: { args: { id: string }; return: void };
  clear_thumbnails: { args: Record<string, never>; return: void };
  generate_image_variant: {
    args: { filePath: string; maxWidth: number; maxHeight: number };
    return: CachedImageResult;
  };
  record_opened_root: { args: { rootPath: string }; return: string[] };
  is_library_migrated: { args: Record<string, never>; return: boolean };
  import_legacy_library: { args: { payload: unknown }; return: boolean };
  sqlite_list_library: { args: Record<string, never>; return: Summary[] };
  sqlite_get_library_view: { args: { shelfSort?: string }; return: LibraryViewDto };
  sqlite_get_manga: { args: { id: string }; return: Manga | undefined };
  sqlite_get_manga_details: { args: { id: string }; return: MangaDetailsDto | undefined };
  sqlite_open_reader: {
    args: { request: OpenReaderRequest };
    return: OpenReaderResponse | undefined;
  };
  sqlite_save_manga: { args: { manga: Manga }; return: SaveMangaResult };
  sqlite_update_page_dimensions: {
    args: { mangaId: string; chapterIndex: number; updates: PageDimensionUpdate[] };
    return: number;
  };
  sqlite_save_progress: {
    args: {
      mangaId: string;
      chapterIndex: number;
      position: Position;
      read: boolean;
      bookmarks?: Position[];
      updateLast: boolean;
      expectedRevision?: number;
      expectedUpdatedAt?: number;
    };
    return: 'saved' | 'stale' | 'missing';
  };
  sqlite_add_bookmark: {
    args: { mangaId: string; chapterName: string; position: Position };
    return: Position[];
  };
  sqlite_remove_bookmark: {
    args: { mangaId: string; chapterName: string; position: Position };
    return: Position[];
  };
  sqlite_set_bookmark_note: {
    args: { mangaId: string; chapterName: string; position: Position };
    return: void;
  };
  sqlite_get_bookmarked_manga_ids: {
    args: Record<string, never>;
    return: { allBookmarkedIds: string[]; mangaBookmarkedIds: string[] };
  };
  get_bookmark_cards: {
    args: { query: BookmarkCardsQuery };
    return: BookmarkCardsResult;
  };
  sqlite_delete_manga: { args: { id: string }; return: void };
  sqlite_clear_library: { args: Record<string, never>; return: void };
  sqlite_reset_progress: { args: Record<string, never>; return: void };
  sqlite_toggle_manga_bookmark: { args: { mangaId: string }; return: boolean };
  sqlite_mark_all_chapters: { args: { mangaId: string; read: boolean }; return: void };
  sqlite_get_settings: { args: Record<string, never>; return: Settings | null };
  sqlite_save_settings: { args: { settings: Settings }; return: void };
  validate_library_backup: { args: { backupJson: string }; return: unknown };
  export_library_backup: { args: Record<string, never>; return: string };
  restore_library_backup: { args: { backupJson: string }; return: void };
  repo_delete_manga: { args: { id: string }; return: void };
  repo_clear_library: { args: Record<string, never>; return: void };
  repo_migrate_legacy_library: {
    args: { payload: { titles: unknown[]; settings?: unknown } };
    return: boolean;
  };
  storage_list_library: { args: Record<string, never>; return: Summary[] };
  storage_get_bookmarked_manga_ids: {
    args: Record<string, never>;
    return: { allBookmarkedIds: string[]; mangaBookmarkedIds: string[] };
  };
  storage_check_access: {
    args: { mangaId?: string; localPath?: string; force?: boolean };
    return: boolean;
  };
  storage_read_manga_page: {
    args: { mangaId?: string; relativePath: string; localPath?: string };
    return: ArrayBuffer | number[] | Uint8Array;
  };
  storage_get_settings: { args: Record<string, never>; return: Settings | null };
  storage_save_settings: { args: { settings: Settings }; return: Settings };
  index_title: {
    args: {
      root: string;
      options?: {
        sort?: string;
        previous?: any;
        targetId?: string;
        warmChapters?: number;
        jobId?: string;
        title?: string;
      };
      onProgress?: unknown;
    };
    return: IndexTitleDto;
  };
  prepare_chapter: {
    args: {
      mangaId: string;
      chapterIndex: number;
      jobId?: string;
      onProgress?: unknown;
    };
    return: PrepareChapterDto;
  };
  plan_desktop_import: {
    args: {
      rootPath: string;
      splitCollection: boolean;
      targetId?: string;
      targetOverrides?: Record<string, string | null>;
    };
    return: DesktopImportPlanResponse;
  };
  run_desktop_import: {
    args: {
      plans: DesktopImportPlanInput[];
      jobId?: string;
      compactReport?: boolean;
      onProgress?: unknown;
    };
    return: BatchImportReportDto;
  };
  discard_desktop_discovery: { args: { folderPaths: string[] }; return: void };
  discover_desktop_source: {
    args: {
      folderPath: string;
      scanId?: string;
      onProgress?: unknown;
    };
    return: DesktopSourceDiscoveryDto;
  };

  schedule_background: { args: { mangaId: string; priorityChapter?: number }; return: boolean };
  stop_background: { args: { mangaId: string }; return: void };
  stop_all_background: { args: Record<string, never>; return: void };
  resume_background: { args: { mangaId?: string }; return: number };

  get_storage_stats: { args: Record<string, never>; return: StorageStats };
  save_file_dialog: {
    args: { defaultName: string; content: string; reportRid?: number };
    return: boolean;
  };
  export_backup_to_file: { args: Record<string, never>; return: boolean };
  import_backup_from_file: { args: Record<string, never>; return: Settings | null };
  record_diagnostic: {
    args: { entry: DiagnosticInputPayload };
    return: DiagnosticRecordPayload | null;
  };
  get_diagnostics: { args: Record<string, never>; return: DiagnosticRecordPayload[] };
  compute_offsets: {
    args: {
      pages: Array<{ width: number; height: number }>;
      options: GeometryOptions;
      measuredHeights?: Record<number, number>;
    };
    return: PageOffset[];
  };
  get_window_range: {
    args: {
      offsets: PageOffset[];
      scrollY: number;
      viewportHeight: number;
      bufferScreenCount?: number;
      threshold?: number;
    };
    return: WindowRange;
  };

  sort_library_entries: {
    args: {
      entries: SortableSummary[];
      shelfSort?: string;
    };
    return: string[];
  };
}

export interface DesktopAPI {
  readonly isDesktop: boolean;
  readonly isTauri: boolean;
  selectFolder(): Promise<string | null>;
  stageComicArchive?(
    archivePath?: string,
    signal?: AbortSignal,
    onProgress?: (progress: IndexScanProgress) => void,
  ): Promise<string | null>;
  discoverLibrary?(
    folderPath: string,
    options?: ListFolderOptions,
  ): Promise<LibraryDiscovery | null>;
  naturalSortPaths?(paths: string[]): Promise<string[]>;
  resolvePath?(mangaId?: string, relativePath?: string, localPath?: string): Promise<string>;
  checkAccess?(mangaId?: string, localPath?: string): Promise<boolean>;
  checkLibraryAccess?(mangaIds?: string[]): Promise<string[]>;
  cancelScan?(scanId: string): Promise<boolean>;
  readFile(absolutePath: string): Promise<ArrayBuffer | null>;
  getImageDimensions?(absolutePath: string): Promise<{ width: number; height: number } | null>;
  setProgressBar(progress: number): void;
  showMainWindow?(): Promise<boolean>;
  saveThumbnail?(id: string, buffer: ArrayBuffer | Uint8Array): Promise<boolean>;
  getThumbnail?(id: string): Promise<ArrayBuffer | null>;
  getThumbnailUrl?(id: string, size?: number): Promise<string | null>;
  deleteThumbnail?(id: string): Promise<void>;
  clearThumbnails?(): Promise<void>;
  generateImageVariant?(
    filePath: string,
    maxWidth: number,
    maxHeight: number,
  ): Promise<CachedImageResult | null>;
  recordOpenedRoot?(rootPath: string): Promise<string[]>;
  isLibraryMigrated?(): Promise<boolean>;
  importLegacyLibrary?(payload: unknown): Promise<boolean>;
  sqliteListLibrary?(): Promise<Summary[]>;
  sqliteGetLibraryView?(shelfSort?: Settings['shelfSort']): Promise<LibraryViewDto>;
  sqliteGetManga?(id: string): Promise<Manga | undefined>;
  sqliteGetMangaDetails?(id: string): Promise<MangaDetailsDto | undefined>;
  sqliteOpenReader?(request: OpenReaderRequest): Promise<OpenReaderResponse | undefined>;
  sqliteSaveManga?(manga: Manga): Promise<SaveMangaResult>;
  sqliteUpdatePageDimensions?(
    mangaId: string,
    chapterIndex: number,
    updates: PageDimensionUpdate[],
  ): Promise<number>;
  sqliteSaveProgress?(params: {
    mangaId: string;
    chapterIndex: number;
    position: Position;
    read: boolean;
    bookmarks?: Position[];
    updateLast: boolean;
    expectedRevision?: number;
    expectedUpdatedAt?: number;
  }): Promise<'saved' | 'stale' | 'missing'>;
  sqliteAddBookmark?(params: {
    mangaId: string;
    chapterName: string;
    position: Position;
  }): Promise<Position[]>;
  sqliteRemoveBookmark?(params: {
    mangaId: string;
    chapterName: string;
    position: Position;
  }): Promise<Position[]>;
  sqliteSetBookmarkNote?(params: {
    mangaId: string;
    chapterName: string;
    position: Position;
  }): Promise<void>;
  sqliteGetBookmarkedMangaIds?(): Promise<{
    allBookmarkedIds: string[];
    mangaBookmarkedIds: string[];
  }>;
  getBookmarkCards?(query: BookmarkCardsQuery): Promise<BookmarkCardsResult>;
  sqliteDeleteManga?(id: string): Promise<void>;
  sqliteClearLibrary?(): Promise<void>;
  repoDeleteManga?(id: string): Promise<void>;
  repoClearLibrary?(): Promise<void>;
  repoMigrateLegacyLibrary?(payload: { titles: unknown[]; settings?: unknown }): Promise<boolean>;
  storageListLibrary?(): Promise<Summary[]>;
  storageGetBookmarkedMangaIds?(): Promise<{
    allBookmarkedIds: string[];
    mangaBookmarkedIds: string[];
  }>;
  storageCheckAccess?(mangaId?: string, localPath?: string, force?: boolean): Promise<boolean>;
  storageReadMangaPage?(
    mangaId?: string,
    relativePath?: string,
    localPath?: string,
  ): Promise<ArrayBuffer | null>;
  storageGetSettings?(): Promise<Settings | undefined>;
  storageSaveSettings?(settings: Settings): Promise<Settings>;
  sqliteResetProgress?(): Promise<void>;
  sqliteToggleMangaBookmark?(mangaId: string): Promise<boolean>;
  sqliteMarkAllChapters?(mangaId: string, read: boolean): Promise<void>;
  sqliteGetSettings?(): Promise<Settings | undefined>;
  sqliteSaveSettings?(settings: Settings): Promise<Settings>;
  exportBackup?(): Promise<string>;
  restoreBackup?(backupJson: string): Promise<Settings>;
  validateBackup?(backupJson: string): Promise<unknown>;
  indexTitle?(
    root: string,
    options?: IndexTitleOptions,
    onProgress?: (progress: IndexScanProgress) => void,
  ): Promise<IndexTitleDto>;
  prepareChapter?(
    mangaId: string,
    chapterIndex: number,
    onProgress?: (progress: IndexScanProgress) => void,
    signal?: AbortSignal,
  ): Promise<PrepareChapterDto>;
  planDesktopImport?(
    rootPath: string,
    splitCollection: boolean,
    targetId?: string,
    targetOverrides?: Record<string, string | null>,
  ): Promise<DesktopImportPlanResponse>;
  runDesktopImport?(
    plans: DesktopImportPlanInput[],
    options?: {
      jobId?: string;
      compactReport?: boolean;
      signal?: AbortSignal;
      onProgress?: (progress: IndexScanProgress) => void;
    },
  ): Promise<BatchImportReportDto>;
  discardDesktopDiscovery?(folderPaths: string[]): Promise<void>;
  discoverDesktopSource?(
    folderPath: string,
    options?: {
      scanId?: string;
      signal?: AbortSignal;
      onProgress?: (progress: IndexScanProgress) => void;
    },
  ): Promise<DesktopSourceDiscoveryDto>;

  scheduleBackground?(mangaId: string, priorityChapter?: number): Promise<boolean>;
  stopBackground?(mangaId: string): Promise<void>;
  stopAllBackground?(): Promise<void>;
  resumeBackground?(mangaId?: string): Promise<number>;

  convertFileSrc?(filePath: string, protocol?: string): string;
  getPageImageUrl?(options: PageImageResourceOptions): string;
  getCoverImageUrl?(mangaId: string, version?: string | number, size?: number): string;
  onDragDrop?(callback: (paths: string[]) => void): () => void;
  checkForUpdate?(): Promise<DesktopUpdateInfo | null>;
  installUpdate?(): Promise<void>;
  getStorageStats?(): Promise<StorageStats>;
  saveFileDialog?(defaultName: string, content: string, reportRid?: number): Promise<boolean>;
  exportBackupToFile?(): Promise<boolean>;
  importBackupFromFile?(): Promise<Settings | null>;
  recordDiagnostic?(entry: DiagnosticInputPayload): Promise<DiagnosticRecordPayload | null>;
  getDiagnostics?(): Promise<DiagnosticRecordPayload[]>;
  computeOffsets(
    pages: Array<Pick<Page, 'width' | 'height'>>,
    options: GeometryOptions,
    measuredHeights?: Record<number, number>,
  ): Promise<PageOffset[]>;
  getWindowRange(
    offsets: PageOffset[],
    scrollY: number,
    viewportHeight: number,
    bufferScreenCount?: number,
    threshold?: number,
  ): Promise<WindowRange>;

  sortLibraryEntries(
    entries: SortableSummary[],
    shelfSort?: Settings['shelfSort'],
  ): Promise<string[]>;
}

export interface DesktopUpdateInfo {
  version: string;
  currentVersion?: string;
  body?: string;
  date?: string;
}
