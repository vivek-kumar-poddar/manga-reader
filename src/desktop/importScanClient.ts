import { type Directory, type Manga } from '../model';
import { limits, withinTime } from '../limits';
import { desktopAPI } from '../tauriBridge';
import { type SourceFile } from './storageClient';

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

export function discardScan(sources: Source[]): void {
  const paths = sources.flatMap(({ localPath }) => (localPath ? [localPath] : []));
  if (paths.length) void desktopAPI.discardDesktopDiscovery?.(paths).catch(() => {});
}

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
  if (!desktopAPI.isDesktop || !desktopAPI.discoverDesktopSource) {
    throw new Error('Desktop discovery API is unavailable.');
  }

  const discovery = await withinTime(
    desktopAPI.discoverDesktopSource(folderPath, {
      signal: options.signal,
      onProgress: (prog) => {
        options.update?.({
          phase: 'discover',
          done: prog.done,
          total: prog.total,
          title: prog.title,
        });
      },
    }),
    limits.ioTimeoutMs * 5,
    'Discovering library',
    options.signal,
  );

  return {
    title: discovery.title,
    localPath: discovery.localPath || folderPath,
    files: new Map(),
    issues: [],
    desktopCandidateCount: discovery.candidateCount,
    desktopChapters: discovery.chapters,
  };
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

export async function refreshFolder(manga: Pick<Manga, 'id' | 'localPath' | 'sort'>) {
  if (!manga.localPath || !desktopAPI.indexTitle)
    throw new Error('The saved folder is unavailable.');
  await desktopAPI.indexTitle(manga.localPath, {
    targetId: manga.id,
    sort: manga.sort,
    hardRefresh: true,
  });
}

export async function resumeBackground(): Promise<void> {
  await desktopAPI.resumeBackground?.();
}
