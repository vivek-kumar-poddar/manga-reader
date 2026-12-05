import { type Directory, type Manga } from '../model';
import { limits, withinTime } from '../limits';
import { desktopAPI } from '../tauriBridge';
import {
  invalidateSummaryCache,
  invalidateBookmarkCache,
  clearDirHandleCache,
  broadcastSync,
  type SourceFile,
} from './storageClient';

export interface Issue {
  path: string;
  reason: string;
}

export interface ScanState {
  phase: 'discover' | 'index';
  done: number;
  total: number;
  title?: string;
}

export interface ScanOptions {
  signal?: AbortSignal;
  update?: (state: ScanState) => void;
}

export interface PrepareChapterOptions {
  signal?: AbortSignal;
  update?: (state: ScanState) => void;
}

export interface ChapterPreview {
  name: string;
  pageCount: number;
}

export type Source = {
  title: string;
  handle?: Directory;
  localPath?: string;
  files: Map<string, SourceFile>;
  issues: Issue[];
  desktopCandidateCount?: number;
  desktopChapters?: ChapterPreview[];
};

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function naturalOrder(a: string, b: string): number {
  return natural.compare(a, b);
}

export async function naturalSortPaths(paths: string[]): Promise<string[]> {
  if (paths.length <= 1) return paths;
  if (desktopAPI.naturalSortPaths) {
    return await desktopAPI.naturalSortPaths(paths);
  }
  return [...paths].sort(naturalOrder);
}

export const ignored = (path: string): boolean =>
  path
    .split('/')
    .some(
      (p) =>
        p.startsWith('.') ||
        p === '__MACOSX' ||
        p.toLowerCase() === 'thumbs.db' ||
        p.toLowerCase() === 'desktop.ini',
    );

export function discardScan(_sources: Source[]): void {}

export async function warmSources(
  _sources: Source[],
  _options: ScanOptions = {},
  _sort: Manga['sort'] = 'natural',
): Promise<void> {}

export async function fromHandle(_handle: Directory, _options: ScanOptions = {}): Promise<Source> {
  throw new Error('fromHandle is not supported in desktop builds');
}

export function fromFiles(_list: File[]): Source[] {
  return [];
}

export function droppedSources(_items: DataTransferItem[], _options: ScanOptions = {}) {
  return async (): Promise<Source[]> => [];
}

export async function splitSource(source: Source): Promise<Source[]> {
  return [source];
}

export function chapterGroups(source: Source): Map<string, number> {
  const groups = new Map<string, number>();
  for (const ch of source.desktopChapters ?? []) {
    groups.set(ch.name, ch.pageCount);
  }
  return groups;
}

export function chapterPreviews(source: Source): ChapterPreview[] {
  return source.desktopChapters ?? [];
}

export async function fromDesktopFolder(
  folderPath: string,
  options: ScanOptions = {},
): Promise<Source> {
  if (!desktopAPI.isDesktop || !desktopAPI.discoverLibrary) {
    throw new Error('Desktop API not available.');
  }
  void desktopAPI.recordOpenedRoot?.(folderPath);
  const folderName = folderPath.split(/[\\/]/).at(-1) ?? folderPath;

  const discovery = await withinTime(
    desktopAPI.discoverLibrary(folderPath, {
      signal: options.signal,
      onProgress: (prog) => {
        options.update?.({
          phase: 'discover',
          done: prog.done,
          total: prog.total,
          title: folderName,
        });
        if (prog.total > 0) {
          desktopAPI.setProgressBar(prog.done / prog.total);
        }
      },
    }),
    limits.ioTimeoutMs * 5,
    'Discovering library',
    options.signal,
  );

  const totalFiles = discovery?.totalFiles ?? 0;
  const firstTitle = discovery?.titles?.[0];
  const desktopChapters: ChapterPreview[] = (firstTitle?.chapters ?? []).map((c) => ({
    name: c.name,
    pageCount: c.pages.length,
  }));

  options.update?.({
    phase: 'discover',
    done: totalFiles,
    total: totalFiles,
    title: folderName,
  });

  return {
    title: folderName,
    localPath: discovery?.rootPath || folderPath,
    files: new Map(),
    issues: [],
    desktopCandidateCount: totalFiles,
    desktopChapters,
  };
}

export async function indexSource(
  source: Source,
  options: ScanOptions = {},
  previous?: Manga,
  sort: Manga['sort'] = 'natural',
  targetId?: string,
) {
  options.signal?.throwIfAborted();
  if (!desktopAPI.indexTitle || !source.localPath) {
    throw new Error('Desktop indexing API is unavailable or folder path is missing.');
  }

  const resolvedTargetId = targetId ?? previous?.id;
  if (resolvedTargetId) stopBackground(resolvedTargetId);

  const confirmedTitle = source.title?.trim() || undefined;
  const jobId = `index-${Math.random().toString(36).slice(2)}`;

  let abortHandler: (() => void) | undefined;
  if (options.signal) {
    abortHandler = () => {
      void desktopAPI.cancelScan?.(jobId);
    };
    options.signal.addEventListener('abort', abortHandler, { once: true });
  }

  try {
    const dto = await desktopAPI.indexTitle(
      source.localPath,
      {
        sort,
        targetId: resolvedTargetId,
        title: confirmedTitle,
        jobId,
        signal: options.signal,
      },
      (progress) => {
        options.signal?.throwIfAborted();
        options.update?.({
          phase: progress.phase as 'discover' | 'index',
          done: progress.done,
          total: progress.total,
          title: confirmedTitle || progress.title,
        });
        if (progress.total > 0) {
          desktopAPI.setProgressBar(Math.min(1, Math.max(0, progress.done / progress.total)));
        }
      },
    );
    options.signal?.throwIfAborted();

    const m: Manga = {
      id: dto.id,
      title: confirmedTitle || dto.title,
      slug: dto.slug,
      localPath: dto.localPath,
      lastChapter: dto.lastChapter,
      addedAt: dto.addedAt,
      updatedAt: dto.updatedAt,
      revision: dto.revision,
      sort: dto.sort as Manga['sort'],
      chapters: (dto.chapters || []).map((c: any) => ({
        ...(c.id ? { id: c.id } : {}),
        name: c.name,
        read: c.read,
        position: c.position,
        bookmarks: c.bookmarks,
        pages: (c.pages || []).map((p: any) => ({
          name: p.name,
          path: p.path,
          width: p.width,
          height: p.height,
          size: p.size,
          modified: p.modified,
          dimensionsPending: p.dimensionsPending,
        })),
      })),
    };

    invalidateSummaryCache();
    invalidateBookmarkCache();
    clearDirHandleCache(m.id);
    broadcastSync({ type: 'library', id: m.id });

    return {
      m,
      issues: [...source.issues, ...dto.issues],
      reused: dto.reused,
    };
  } finally {
    if (abortHandler && options.signal) {
      options.signal.removeEventListener('abort', abortHandler);
    }
  }
}

export async function prepareChapter(
  m: Manga,
  index: number,
  options: PrepareChapterOptions = {},
): Promise<Issue[]> {
  options.signal?.throwIfAborted();
  const chapter = m.chapters[index];
  if (!chapter) return [];
  if (!chapter.pages.some((p) => p.dimensionsPending)) return [];
  if (!desktopAPI.prepareChapter) {
    throw new Error('Desktop prepareChapter API is unavailable.');
  }

  const dto = await desktopAPI.prepareChapter(
    m.id,
    index,
    (prog) => {
      options.signal?.throwIfAborted();
      options.update?.({
        phase: 'index',
        done: prog.done,
        total: prog.total,
        title: chapter.name,
      });
    },
    options.signal,
  );
  options.signal?.throwIfAborted();

  if (dto.pages.length > 0) {
    m.chapters[index] = {
      ...chapter,
      pages: dto.pages.map((p) => ({
        name: p.name,
        path: p.path,
        width: p.width,
        height: p.height,
        size: p.size,
        modified: p.modified,
        dimensionsPending: p.dimensionsPending,
      })),
    };
  }
  if (dto.updated) {
    m.updatedAt = dto.updatedAt;
    m.revision = dto.revision;
  }
  return dto.issues;
}

export function stopBackground(id: string): void {
  void desktopAPI.stopBackground?.(id);
}

export function stopAllBackground(): void {
  void desktopAPI.stopAllBackground?.();
}

export function scheduleBackground(manga: Manga, priorityChapter?: number): void {
  if (!manga.chapters.some((c) => c.pages.some((p) => p.dimensionsPending))) return;
  void desktopAPI.scheduleBackground?.(manga.id, priorityChapter);
}

export async function resumeBackground(): Promise<void> {
  await desktopAPI.resumeBackground?.();
}
