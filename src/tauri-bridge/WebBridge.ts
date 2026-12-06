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
import type {
  DesktopAPI,
  LibraryDiscovery,
  CachedImageResult,
  BookmarkCardsQuery,
  BookmarkCardsResult,
  LibraryViewDto,
  MangaDetailsDto,
  OpenReaderRequest,
  OpenReaderResponse,
  PageDimensionUpdate,
  SaveMangaResult,
  IndexTitleDto,
  PrepareChapterDto,
  DesktopImportPlanResponse,
  BatchImportReportDto,
  DesktopSourceDiscoveryDto,
  PageImageResourceOptions,
  DesktopUpdateInfo,
  StorageStats,
  DiagnosticInputPayload,
  DiagnosticRecordPayload,
  SortableSummary,
} from './types';

export class WebDesktopBridge implements DesktopAPI {
  readonly isDesktop = false;
  readonly isTauri = false;

  onDragDrop(): () => void {
    return () => {};
  }

  async selectFolder(): Promise<string | null> {
    return null;
  }

  async discoverLibrary(): Promise<LibraryDiscovery | null> {
    return null;
  }

  async naturalSortPaths(paths: string[]): Promise<string[]> {
    return paths;
  }

  async resolvePath(_mangaId?: string, relativePath = '', localPath?: string): Promise<string> {
    if (localPath) {
      const sep = localPath.includes('\\') ? '\\' : '/';
      return `${localPath}${sep}${relativePath.split('/').join(sep)}`;
    }
    return relativePath;
  }

  async checkAccess(): Promise<boolean> {
    return true;
  }

  async checkLibraryAccess(): Promise<string[]> {
    return [];
  }

  async cancelScan(): Promise<boolean> {
    return false;
  }

  async readFile(): Promise<ArrayBuffer | null> {
    return null;
  }

  async getImageDimensions(): Promise<{ width: number; height: number } | null> {
    return null;
  }

  setProgressBar(): void {}

  async showMainWindow(): Promise<boolean> {
    return false;
  }

  async saveThumbnail(): Promise<boolean> {
    return false;
  }

  async getThumbnail(): Promise<ArrayBuffer | null> {
    return null;
  }

  async getThumbnailUrl(): Promise<string | null> {
    return null;
  }

  async deleteThumbnail(): Promise<void> {}

  async clearThumbnails(): Promise<void> {}

  async generateImageVariant(): Promise<CachedImageResult | null> {
    return null;
  }

  async recordOpenedRoot(): Promise<string[]> {
    return [];
  }

  async isLibraryMigrated(): Promise<boolean> {
    return false;
  }

  async importLegacyLibrary(): Promise<boolean> {
    return false;
  }

  async sqliteListLibrary(): Promise<Summary[]> {
    return [];
  }

  async sqliteGetLibraryView(_shelfSort?: Settings['shelfSort']): Promise<LibraryViewDto> {
    return { sortedIds: [], mangaBookmarkedIds: [], inaccessibleIds: [] };
  }

  async sqliteGetManga(): Promise<Manga | undefined> {
    return undefined;
  }

  async sqliteGetMangaDetails(): Promise<MangaDetailsDto | undefined> {
    return undefined;
  }

  async sqliteOpenReader(_request: OpenReaderRequest): Promise<OpenReaderResponse | undefined> {
    return undefined;
  }

  async sqliteSaveManga(manga: Manga): Promise<SaveMangaResult> {
    return {
      slug: manga.slug || '',
      revision: manga.revision ?? 1,
      updatedAt: manga.updatedAt ?? Date.now(),
    };
  }

  async sqliteUpdatePageDimensions(
    _mangaId: string,
    _chapterIndex: number,
    _updates: PageDimensionUpdate[],
  ): Promise<number> {
    return 0;
  }

  async sqliteSaveProgress(): Promise<'saved' | 'stale' | 'missing'> {
    return 'saved';
  }

  async sqliteAddBookmark(): Promise<Position[]> {
    return [];
  }

  async sqliteRemoveBookmark(): Promise<Position[]> {
    return [];
  }

  async sqliteGetBookmarkedMangaIds(): Promise<{
    allBookmarkedIds: string[];
    mangaBookmarkedIds: string[];
  }> {
    return { allBookmarkedIds: [], mangaBookmarkedIds: [] };
  }

  async getBookmarkCards(_query: BookmarkCardsQuery = {}): Promise<BookmarkCardsResult> {
    return { cards: [], total: 0 };
  }

  async sqliteDeleteManga(): Promise<void> {}

  async sqliteClearLibrary(): Promise<void> {}

  async repoDeleteManga(): Promise<void> {}

  async repoClearLibrary(): Promise<void> {}

  async repoMigrateLegacyLibrary(): Promise<boolean> {
    return false;
  }

  async sqliteResetProgress(): Promise<void> {}

  async sqliteToggleMangaBookmark(): Promise<boolean> {
    return false;
  }

  async sqliteMarkAllChapters(): Promise<void> {}

  async sqliteGetSettings(): Promise<Settings | undefined> {
    return undefined;
  }

  async sqliteSaveSettings(settings: Settings): Promise<Settings> {
    return settings;
  }

  async storageListLibrary(): Promise<Summary[]> {
    return [];
  }

  async storageGetBookmarkedMangaIds(): Promise<{
    allBookmarkedIds: string[];
    mangaBookmarkedIds: string[];
  }> {
    return { allBookmarkedIds: [], mangaBookmarkedIds: [] };
  }

  async storageCheckAccess(): Promise<boolean> {
    return false;
  }

  async storageReadMangaPage(): Promise<ArrayBuffer | null> {
    return null;
  }

  async storageGetSettings(): Promise<Settings | undefined> {
    return undefined;
  }

  async storageSaveSettings(settings: Settings): Promise<Settings> {
    return settings;
  }

  async exportBackup(): Promise<string> {
    return '';
  }

  async restoreBackup(): Promise<Settings> {
    return {} as Settings;
  }

  async validateBackup(): Promise<unknown> {
    return null;
  }

  async indexTitle(): Promise<IndexTitleDto> {
    throw new Error('indexTitle is only available in desktop environment.');
  }

  async prepareChapter(): Promise<PrepareChapterDto> {
    throw new Error('prepareChapter is only available in desktop environment.');
  }

  async planDesktopImport(): Promise<DesktopImportPlanResponse> {
    throw new Error('planDesktopImport is only available in desktop environment.');
  }

  async runDesktopImport(): Promise<BatchImportReportDto> {
    throw new Error('runDesktopImport is only available in desktop environment.');
  }

  async discoverDesktopSource(): Promise<DesktopSourceDiscoveryDto> {
    throw new Error('discoverDesktopSource is only available in desktop environment.');
  }

  convertFileSrc(filePath: string): string {
    return filePath;
  }

  getPageImageUrl(_options: PageImageResourceOptions): string {
    return '';
  }

  getCoverImageUrl(_mangaId: string, _version?: string | number, _size?: number): string {
    return '';
  }

  async checkForUpdate(): Promise<DesktopUpdateInfo | null> {
    return null;
  }

  async installUpdate(): Promise<void> {}

  async getStorageStats(): Promise<StorageStats> {
    return { db_bytes: 0, cache_bytes: 0, total_bytes: 0 };
  }

  async saveFileDialog(_defaultName: string, _content: string): Promise<boolean> {
    return false;
  }

  async exportBackupToFile(): Promise<boolean> {
    return false;
  }

  async importBackupFromFile(): Promise<Settings | null> {
    return null;
  }

  async recordDiagnostic(_entry: DiagnosticInputPayload): Promise<DiagnosticRecordPayload | null> {
    return null;
  }

  async getDiagnostics(): Promise<DiagnosticRecordPayload[]> {
    return [];
  }

  async computeOffsets(
    pages: Array<Pick<Page, 'width' | 'height'>>,
    options: GeometryOptions,
    measuredHeights?: Record<number, number>,
  ): Promise<PageOffset[]> {
    const offsets: PageOffset[] = [];
    let currentTop = 0;
    const safeZoom = Math.max(0.1, options.zoom || 1);
    for (let i = 0; i < pages.length; i++) {
      let height = measuredHeights?.[i];
      if (height === undefined || height <= 0 || !Number.isFinite(height)) {
        const p = pages[i];
        const nativeWidth = Math.max(1, p.width) * safeZoom;
        const aspect = Math.max(1, p.width) / Math.max(1, p.height);
        const readingW =
          options.maxWidth > 0 ? options.maxWidth * safeZoom : options.containerWidth;
        const targetW = Math.max(
          1,
          Math.round(Math.min(options.containerWidth, readingW, nativeWidth)),
        );
        height = Math.max(1, Math.round(targetW / aspect));
      }
      const bottom = currentTop + height;
      offsets.push({ page: i, top: currentTop, height, bottom });
      currentTop = bottom;
    }
    return offsets;
  }

  async getWindowRange(
    offsets: PageOffset[],
    scrollY: number,
    viewportHeight: number,
    bufferScreenCount?: number,
    threshold?: number,
  ): Promise<WindowRange> {
    const count = offsets.length;
    const thresh = threshold ?? 8;
    if (count <= thresh) {
      return {
        startIndex: 0,
        endIndex: Math.max(0, count - 1),
        topSpacer: 0,
        bottomSpacer: 0,
      };
    }

    const safeViewportHeight =
      viewportHeight <= 0 || !Number.isFinite(viewportHeight) ? 800 : Math.max(1, viewportHeight);
    const bufScreens = Math.max(1, bufferScreenCount ?? 3);
    const buffer = safeViewportHeight * bufScreens;
    const minY = Math.max(0, scrollY - buffer);
    const maxY = scrollY + safeViewportHeight + buffer;

    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid].bottom >= minY) hi = mid;
      else lo = mid + 1;
    }
    const startIndex = lo;
    hi = count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (offsets[mid].top <= maxY) lo = mid;
      else hi = mid - 1;
    }
    const endIndex = Math.min(count - 1, Math.max(startIndex, lo));

    return {
      startIndex,
      endIndex,
      topSpacer: Math.max(0, offsets[startIndex].top),
      bottomSpacer: Math.max(0, offsets[count - 1].bottom - offsets[endIndex].bottom),
    };
  }

  async sortLibraryEntries(
    entries: SortableSummary[],
    shelfSort: Settings['shelfSort'] = 'recent',
  ): Promise<string[]> {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    return [...entries]
      .sort((a, b) => {
        const byTitle = collator.compare(a.title, b.title);
        return (
          (shelfSort === 'title'
            ? byTitle
            : shelfSort === 'added'
              ? b.addedAt - a.addedAt
              : shelfSort === 'progress'
                ? b.chaptersRead / Math.max(1, b.chapterCount) -
                  a.chaptersRead / Math.max(1, a.chapterCount)
                : b.updatedAt - a.updatedAt) ||
          byTitle ||
          collator.compare(a.id, b.id)
        );
      })
      .map((e) => e.id);
  }
}
