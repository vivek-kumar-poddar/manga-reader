export interface Directory extends FileSystemDirectoryHandle {
  values(): AsyncIterableIterator<FileSystemHandle>;
  queryPermission(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'read' }): Promise<PermissionState>;
}
export interface Page {
  dimensionsPending?: boolean;
  name: string;
  path: string;
  width: number;
  height: number;
  size?: number;
  modified?: number;
}

export function pageMetadata(page: Page): Page {
  const { name, path, width, height, size, modified, dimensionsPending } = page;
  return { name, path, width, height, size, modified, dimensionsPending };
}

export interface PageOffset {
  page: number;
  top: number;
  height: number;
  bottom: number;
}
export interface GeometryOptions {
  containerWidth: number;
  viewportHeight: number;
  layout: Settings['layout'];
  maxWidth: number;
  zoom: number;
}
export interface WindowRange {
  startIndex: number;
  endIndex: number;
  topSpacer: number;
  bottomSpacer: number;
}
export const BOOKMARK_NOTE_LIMIT = 1000;

export interface Position {
  page: number;
  path?: string;
  fraction: number;
  mangaBookmark?: boolean;
  timestamp?: number;
  note?: string;
}
export interface Chapter {
  id?: string;
  name: string;
  pages: Page[];
  read: boolean;
  position?: Position;
  bookmarks?: Position[];
}
export interface Manga {
  id: string;
  slug?: string;
  title: string;
  chapters: Chapter[];
  handle?: Directory;
  localPath?: string;
  imageCount?: number;
  cover?: Blob;
  lastChapter: number;
  addedAt: number;
  updatedAt: number;
  revision?: number;
  sort?: 'natural' | 'name' | 'reverse';
}
export type Summary = Omit<Manga, 'chapters' | 'cover'> & {
  chapterCount: number;
  chaptersRead: number;
  lastChapterName: string;
  hasProgress: boolean;
  pageProgress?: { page: number; total: number };
  indexedAt: number;
  revision?: number;
};
export interface Progress {
  mangaId: string;
  chapter: string;
  read: boolean;
  position?: Position;
  bookmarks?: Position[];
}
export interface Settings {
  shelfSort?: 'recent' | 'title' | 'added' | 'progress';
  theme: 'system' | 'light' | 'dark';
  mode: 'continuous' | 'single';
  layout: 'width' | 'height' | 'auto' | 'max';
  maxWidth: number;
  seconds: number;
  advance: boolean;
  reduced: boolean;
  lowQuality: boolean;
  customSeconds: boolean;
  autoHideBars: boolean;
  resumeDelay: number;
  direction: 'ltr' | 'rtl';
  spread: boolean;
  singleCover: boolean;
  endAction: 'next' | 'stop' | 'replay';
  fontSizeTitle: number;
  fontSizeUi: number;
  fontSizeButton: number;
  fontSizeScale?: number;
  confirmDelete?: boolean;
}
export const defaults: Settings = {
  theme: 'system',
  mode: 'continuous',
  layout: 'max',
  maxWidth: 920,
  seconds: 3,
  advance: true,
  reduced: false,
  lowQuality: false,
  customSeconds: false,
  autoHideBars: true,
  resumeDelay: 1.8,
  direction: 'ltr',
  spread: false,
  singleCover: true,
  endAction: 'next',
  fontSizeTitle: 28,
  fontSizeUi: 15,
  fontSizeButton: 14,
  fontSizeScale: 1,
  confirmDelete: false,
};

export interface LibraryRepo {
  listLibrary(): Promise<Summary[]>;
  getManga(id: string): Promise<Manga | undefined>;
  getCover(id: string): Promise<Blob | undefined>;
  allManga(): Promise<Manga[]>;
  saveManga(manga: Manga): Promise<void>;
  saveProgress(
    m: Manga,
    index: number,
    position: Position,
    read: boolean,
    bookmarks?: Position[],
    updateLast?: boolean,
  ): Promise<'saved' | 'stale' | 'missing'>;
  getBookmarkedMangaIds(): Promise<Set<string>>;
  getMangaBookmarkedIds(): Promise<Set<string>>;
  addBookmark(mangaId: string, chapterName: string, position: Position): Promise<Position[]>;
  removeBookmark(mangaId: string, chapterName: string, position: Position): Promise<Position[]>;
  deleteManga(id: string): Promise<void>;
  clearLibrary(): Promise<void>;
  resetProgress(): Promise<void>;
  toggleMangaBookmark(mangaId: string): Promise<boolean>;
  markAllChapters(mangaId: string, read: boolean): Promise<void>;
  getStoredSettings(): Promise<Settings | undefined>;
  saveStoredSettings(settings: Settings): Promise<Settings>;
  exportBackup?(): Promise<string>;
  restoreBackup(backup: { manga: Manga[]; settings: Settings } | string): Promise<Settings>;
  importBackupFromFile?(): Promise<Settings | null>;
  invalidateCaches?(): void;
}
