import { type Directory, type Page, type Manga } from '../model';
import { matchingPosition } from './validation';
import {
  limits,
  LimitError,
  assertAtMost,
  assertPathLimits,
  assertImageDimensions,
  withinTime,
} from '../limits';
import { desktopAPI } from '../tauri-bridge/api';
import { dimensions, thumbnail, imageFile } from '../tauri-bridge/imageUtils';
import { readImageHeader } from '../tauri-bridge/imageHeaders';
import {
  db,
  getManga,
  listLibrary,
  saveManga,
  getMangaIdb,
  saveMangaIdb,
  fileFor,
  access,
  errorMessage,
  onMangaDelete,
  sessionFiles,
  invalidateSummaryCache,
  invalidateBookmarkCache,
  clearDirHandleCache,
  broadcastSync,
  type SourceFile,
} from './storage';

import { naturalOrder } from './indexing/ordering';
import { planInWorker } from './indexing/workerClient';
import { buildIndexPlan } from './indexing/plan';

export { naturalOrder } from './indexing/ordering';

function generateUUID(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const lexical = new Intl.Collator(undefined, { sensitivity: 'base' });

export async function naturalSortPaths(paths: string[]): Promise<string[]> {
  if (paths.length <= 1) return paths;
  if (desktopAPI.isDesktop && desktopAPI.naturalSortPaths) {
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

const tick = () => {
  const sched = (
    typeof globalThis !== 'undefined'
      ? (globalThis as Record<string, unknown>).scheduler
      : undefined
  ) as { yield?: () => Promise<void> } | undefined;
  return typeof sched?.yield === 'function'
    ? sched.yield()
    : new Promise<void>((r) => setTimeout(r, 0));
};

function getDecodeConcurrency(): number {
  if (desktopAPI.isDesktop && typeof navigator !== 'undefined') {
    const cores = navigator.hardwareConcurrency || 4;
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
    if (cores >= 8 && (!mem || mem >= 8)) return 6;
    if (cores >= 4 && (!mem || mem >= 4)) return 4;
  }
  return limits.decodeConcurrency;
}

const MAX_SESSION_DIMENSIONS = 4000;
const sessionDimensions = new Map<string, { width: number; height: number }>();

function setSessionDimension(key: string, dim: { width: number; height: number }): void {
  if (sessionDimensions.has(key)) {
    sessionDimensions.delete(key);
  } else if (sessionDimensions.size >= MAX_SESSION_DIMENSIONS) {
    const oldest = sessionDimensions.keys().next().value;
    if (oldest) sessionDimensions.delete(oldest);
  }
  sessionDimensions.set(key, dim);
}

function clearSessionDimensions(mangaId?: string): void {
  if (!mangaId) {
    sessionDimensions.clear();
    return;
  }
  const prefix = `${mangaId}:`;
  for (const key of sessionDimensions.keys()) {
    if (key.startsWith(prefix)) sessionDimensions.delete(key);
  }
}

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
  folderRefresh?: 'hard' | 'startup';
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

function alive(signal?: AbortSignal) {
  signal?.throwIfAborted();
}

export type { SourceFile };

export type Source = {
  title: string;
  handle?: Directory;
  localPath?: string;
  files: Map<string, SourceFile>;
  issues: Issue[];
  desktopCandidateCount?: number;
  desktopChapters?: ChapterPreview[];
};

const readFile = (f: SourceFile) =>
  withinTime(
    f instanceof File ? Promise.resolve(f) : f.getFile(),
    limits.ioTimeoutMs,
    'Reading file',
  );

const scanned = new WeakMap<SourceFile, Promise<{ file: File; width: number; height: number }>>();

function scanImage(entry: SourceFile, signal?: AbortSignal) {
  let task = scanned.get(entry);
  if (!task) {
    task = (async () => {
      alive(signal);
      const file = await readFile(entry);
      if (!file.size) throw new Error('Empty file.');
      const size = await dimensions(file, signal);
      alive(signal);
      return { file, ...size };
    })();
    scanned.set(entry, task);
    void task.catch(() => {
      if (scanned.get(entry) === task) scanned.delete(entry);
    });
  }
  return task;
}

export function discardScan(sources: Source[]) {
  for (const source of sources) for (const entry of source.files.values()) scanned.delete(entry);
}

export async function warmSources(
  sources: Source[],
  options: ScanOptions = {},
  sort: Manga['sort'] = 'natural',
) {
  assertSourcesLimits(sources);
  for (const source of sources) {
    if (desktopAPI.isDesktop && source.localPath) continue;
    options.update?.({ phase: 'discover', done: source.files.size, total: 0, title: source.title });
    const compare =
      sort === 'name'
        ? lexical.compare
        : sort === 'reverse'
          ? (a: string, b: string) => naturalOrder(b, a)
          : naturalOrder;
    const chapterKeys = [...chapterGroups(source).keys()];
    chapterKeys.sort(compare);
    const chapters = new Set(chapterKeys.slice(0, limits.warmChapters));
    const entries = [...source.files].filter(([path]) =>
      chapters.has(path.includes('/') ? path.split('/').slice(0, -1).join(' / ') : 'Root pages'),
    );
    await pooled(
      entries,
      async ([, entry]) => {
        try {
          await scanImage(entry, options.signal);
        } catch (e) {
          alive(options.signal);
          if (e instanceof DOMException && e.name === 'AbortError') {
            scanned.delete(entry);
            try {
              await scanImage(entry, options.signal);
            } catch {
              alive(options.signal);
            }
          }
        }
      },
      options.signal,
    );
  }
}

function assertSourceLimits(source: Source) {
  if (source.desktopCandidateCount !== undefined) {
    assertAtMost(source.desktopCandidateCount, limits.pagesPerTitle, 'Image candidates per title');
    assertAtMost(
      source.desktopChapters?.length ?? 0,
      limits.chaptersPerTitle,
      'Chapters per title',
    );
    return;
  }
  assertAtMost(source.files.size, limits.pagesPerTitle, 'Image candidates per title');
  for (const path of source.files.keys()) assertPathLimits(path);
  assertAtMost(chapterGroups(source).size, limits.chaptersPerTitle, 'Chapters per title');
}

function assertSourcesLimits(sources: Source[]) {
  assertAtMost(sources.length, limits.titles, 'Selected titles');
  let total = 0;
  for (const source of sources) {
    total += source.desktopCandidateCount ?? source.files.size;
    assertAtMost(total, limits.discoveryEntries, 'Selected image candidates');
    assertSourceLimits(source);
  }
}

async function* directoryEntries(dir: Directory, signal?: AbortSignal) {
  const iterator = dir.values();
  try {
    for (let count = 0; count <= limits.discoveryEntries; count++) {
      alive(signal);
      const result = await withinTime(
        iterator.next(),
        limits.ioTimeoutMs,
        'Reading folder',
        signal,
      );
      if (result.done) return;
      assertAtMost(count + 1, limits.discoveryEntries, 'Folder entries');
      yield result.value;
    }
  } finally {
    if (iterator.return)
      await withinTime(iterator.return(), limits.ioTimeoutMs, 'Closing folder iterator');
  }
}

export async function fromHandle(handle: Directory, options: ScanOptions = {}): Promise<Source> {
  if (typeof __DESKTOP_BUILD__ !== 'undefined' && __DESKTOP_BUILD__) {
    throw new Error('fromHandle is not supported in desktop builds');
  }
  const source: Source = { title: handle.name, handle, files: new Map(), issues: [] };
  let count = 0;
  const chapterNames = new Set<string>();
  let discovered = 0;
  const add = (path: string, entry: SourceFile) => {
    assertPathLimits(path);
    assertAtMost(
      source.files.size + (source.files.has(path) ? 0 : 1),
      limits.pagesPerTitle,
      'Image candidates per title',
    );
    source.files.set(path, entry);
    const chapter = path.includes('/') ? path.split('/').slice(0, -1).join(' / ') : 'Root pages';
    const isRootFile = !path.includes('/');
    const isCover = isRootFile && /^(thumbnail|cover)\./i.test(path);
    if (!isCover && !chapterNames.has(chapter)) {
      chapterNames.add(chapter);
      assertAtMost(chapterNames.size, limits.chaptersPerTitle, 'Chapters per title');
    }
  };

  interface StackFrame {
    dir: Directory;
    prefix: string;
    depth: number;
  }
  const stack: StackFrame[] = [{ dir: handle, prefix: '', depth: 0 }];
  let lastYield = performance.now();

  try {
    while (stack.length > 0) {
      alive(options.signal);
      const { dir, prefix, depth } = stack.pop()!;
      if (depth > limits.directoryDepth) {
        source.issues.push({
          path: prefix,
          reason: `Folder nesting exceeds ${limits.directoryDepth} levels.`,
        });
        continue;
      }
      try {
        const entries: FileSystemHandle[] = [];
        for await (const entry of directoryEntries(dir, options.signal)) {
          alive(options.signal);
          assertAtMost(++discovered, limits.discoveryEntries, 'Discovered entries');
          assertAtMost(
            (prefix + entry.name).length,
            limits.pathChars,
            'Relative path length (characters)',
          );
          if (!ignored(prefix + entry.name)) entries.push(entry);
        }
        entries.sort((a, b) => naturalOrder(a.name, b.name));

        for (let i = entries.length - 1; i >= 0; i--) {
          const entry = entries[i];
          const path = prefix + entry.name;
          if (entry.kind === 'directory') {
            stack.push({ dir: entry as Directory, prefix: path + '/', depth: depth + 1 });
          }
        }

        for (const entry of entries) {
          if (entry.kind === 'directory') continue;
          alive(options.signal);
          const path = prefix + entry.name;
          try {
            if (imageFile({ name: entry.name, type: '' })) add(path, entry as FileSystemFileHandle);
            else {
              const file = await readFile(entry as FileSystemFileHandle);
              if (imageFile(file)) add(path, entry as FileSystemFileHandle);
            }
          } catch (e) {
            alive(options.signal);
            if (e instanceof LimitError) throw e;
            source.issues.push({ path, reason: errorMessage(e) });
          }
          count++;
          const now = performance.now();
          if (count % 16 === 0 || now - lastYield >= 10) {
            lastYield = now;
            options.update?.({ phase: 'discover', done: count, total: 0, title: handle.name });
            await tick();
          }
        }
      } catch (e) {
        alive(options.signal);
        if (e instanceof LimitError) throw e;
        source.issues.push({ path: prefix || handle.name, reason: errorMessage(e) });
      }
    }

    alive(options.signal);
    options.update?.({ phase: 'discover', done: count, total: count, title: handle.name });
    return source;
  } catch (e) {
    discardScan([source]);
    throw e;
  }
}

export function fromFiles(list: File[]): Source[] {
  if (typeof __DESKTOP_BUILD__ !== 'undefined' && __DESKTOP_BUILD__) return [];
  assertAtMost(list.length, limits.discoveryEntries, 'Selected files');
  const groups = new Map<string, Source>();
  for (const f of list) {
    const parts = (f.webkitRelativePath || f.name).split('/');
    const title = parts.length > 1 ? parts.shift()! : 'Selected images';
    const path = parts.join('/');
    if (ignored(path) || !imageFile(f)) continue;
    assertPathLimits(path);
    const group = groups.get(title) || { title, files: new Map(), issues: [] };
    group.files.set(path, f);
    groups.set(title, group);
    assertAtMost(group.files.size, limits.pagesPerTitle, 'Image candidates per title');
    assertAtMost(groups.size, limits.titles, 'Selected titles');
  }
  const sources = [...groups.values()];
  sources.forEach(assertSourceLimits);
  return sources;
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

interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file(cb: (f: File) => void, err: (e: Error) => void): void;
  createReader(): { readEntries(cb: (e: Entry[]) => void, err: (e: Error) => void): void };
}

export function droppedSources(
  items: DataTransferItem[],
  options: ScanOptions,
): () => Promise<Source[]> {
  if (typeof __DESKTOP_BUILD__ !== 'undefined' && __DESKTOP_BUILD__) {
    return async () => [];
  }
  if (items.length > limits.discoveryEntries)
    return async () => {
      throw new LimitError(`Dropped items exceed the limit of ${limits.discoveryEntries}.`);
    };
  const entries = items
    .filter((i) => i.kind === 'file')
    .map((item) => {
      const typed = item as DataTransferItem & {
        getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
      };
      return {
        entry: item.webkitGetAsEntry?.() as unknown as Entry | null,
        file: item.getAsFile(),
        handle: typed.getAsFileSystemHandle
          ? withinTime(
              typed.getAsFileSystemHandle(),
              limits.ioTimeoutMs,
              'Reading dropped handle',
              options.signal,
            ).catch(() => null)
          : undefined,
      };
    });
  return async () => {
    let discovered = 0;
    const sources: Source[] = [],
      loose: File[] = [];
    for (const item of entries) {
      alive(options.signal);
      assertAtMost(sources.length + 1, limits.titles, 'Dropped titles');
      const handle = await item.handle;
      if (handle?.kind === 'directory') {
        sources.push(await fromHandle(handle as Directory, options));
        assertSourcesLimits(sources);
        continue;
      }
      if (item.entry?.isDirectory) {
        const files = new Map<string, SourceFile>(),
          issues: Issue[] = [];
        async function walk(e: Entry, path: string, depth: number) {
          alive(options.signal);
          if (ignored(path)) return;
          if (!e.isFile && depth > limits.directoryDepth) {
            issues.push({
              path,
              reason: `Folder nesting exceeds ${limits.directoryDepth} levels.`,
            });
            return;
          }
          try {
            assertAtMost(path.length, limits.pathChars, 'Relative path length (characters)');
            if (e.isFile) {
              if (imageFile({ name: e.name, type: '' })) {
                assertPathLimits(path);
                assertAtMost(
                  files.size + (files.has(path) ? 0 : 1),
                  limits.pagesPerTitle,
                  'Image candidates per title',
                );
                files.set(
                  path,
                  await withinTime(
                    new Promise<File>((r, j) => e.file(r, j)),
                    limits.ioTimeoutMs,
                    'Reading dropped file',
                    options.signal,
                  ),
                );
              }
              return;
            }
            const reader = e.createReader();
            while (true) {
              alive(options.signal);
              const list = await withinTime(
                new Promise<Entry[]>((r, j) => reader.readEntries(r, j)),
                limits.ioTimeoutMs,
                'Reading dropped folder',
                options.signal,
              );
              if (!list.length) break;
              discovered += list.length;
              assertAtMost(discovered, limits.discoveryEntries, 'Discovered entries');
              for (const child of list.sort((a, b) => naturalOrder(a.name, b.name)))
                await walk(child, path ? path + '/' + child.name : child.name, depth + 1);
              options.update?.({
                phase: 'discover',
                done: files.size,
                total: 0,
                title: item.entry?.name,
              });
              await tick();
            }
          } catch (e) {
            alive(options.signal);
            if (e instanceof LimitError) throw e;
            issues.push({ path, reason: errorMessage(e) });
          }
        }
        await walk(item.entry, '', 0);
        const dirSource = { title: item.entry.name, files, issues };
        sources.push(dirSource);
        assertSourcesLimits(sources);
      } else if (item.file) loose.push(item.file);
    }
    sources.push(...fromFiles(loose));
    assertSourcesLimits(sources);
    return sources;
  };
}

export async function splitSource(source: Source): Promise<Source[]> {
  assertSourceLimits(source);

  const result = new Map<string, Source>();
  const sep = source.localPath?.includes('\\') ? '\\' : '/';
  for (const [path, file] of source.files) {
    const parts = path.split('/');
    const isSub = parts.length > 1;
    const title = isSub ? parts.shift()! : source.title + ' — root pages';
    let s = result.get(title);
    if (!s) {
      const childLocalPath =
        source.localPath && isSub
          ? `${source.localPath.replace(/[\\/]+$/, '')}${sep}${title}`
          : source.localPath;
      s = { title, localPath: childLocalPath, files: new Map(), issues: [] };
      result.set(title, s);
      assertAtMost(result.size, limits.titles, 'Selected titles');
    }
    s.files.set(parts.join('/'), file);
  }
  for (const s of result.values())
    if (source.handle && s.title !== source.title + ' — root pages') {
      try {
        s.handle = (await withinTime(
          source.handle.getDirectoryHandle(s.title),
          limits.ioTimeoutMs,
          'Opening subfolder',
        )) as Directory;
      } catch (e) {
        s.issues.push({ path: s.title, reason: errorMessage(e) });
      }
    }
  return result.size > 0 ? [...result.values()] : [source];
}

export function chapterGroups(source: Source) {
  const groups = new Map<string, number>();
  for (const path of source.files.keys()) {
    const parts = path.split('/');
    const name = parts.length === 1 ? 'Root pages' : parts.slice(0, -1).join(' / ');
    if (parts.length === 1 && /^(thumbnail|cover)\./i.test(path) && source.files.size > 1) continue;
    groups.set(name, (groups.get(name) || 0) + 1);
  }
  return groups;
}

export function chapterPreviews(source: Source): ChapterPreview[] {
  if (source.desktopChapters) return source.desktopChapters;
  const groups = chapterGroups(source);
  return Array.from(groups.entries(), ([name, pageCount]) => ({ name, pageCount }));
}

function chapterMatch(name: string, pages: Page[], old: Manga | undefined) {
  const exact = old?.chapters.find((c) => c.name === name);
  if (exact) return exact;
  const signature = (p: Page) => `${p.name}\0${p.size ?? ''}\0${p.modified ?? ''}`;
  const values = new Set(pages.map(signature));
  const matches = old?.chapters.filter(
    (c) => c.pages.length === pages.length && c.pages.every((p) => values.has(signature(p))),
  );
  return matches?.length === 1 ? matches[0] : undefined;
}

async function pooled<T>(
  items: T[],
  work: (item: T) => Promise<void>,
  signal?: AbortSignal,
  concurrency = getDecodeConcurrency(),
) {
  let next = 0;
  const results = await Promise.allSettled(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        alive(signal);
        await work(items[next++]);
      }
    }),
  );
  const failure = results.find((r) => r.status === 'rejected');
  if (failure?.status === 'rejected') throw failure.reason;
}

async function readBackgroundDimensions(file: File, signal?: AbortSignal) {
  const prefixBytes = 4096;
  const header = await withinTime(
    readImageHeader(file, prefixBytes).then((size) =>
      size || file.size <= prefixBytes ? size : readImageHeader(file),
    ),
    limits.ioTimeoutMs,
    'Reading image header',
    signal,
  );
  if (header) return { width: header[0], height: header[1] };
  if (file.size > 100 * 1024 * 1024) throw new Error('Image exceeds the background decode limit.');
  return withinTime(
    createImageBitmap(file).then((bitmap) => {
      const size = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return size;
    }),
    limits.imageTimeoutMs,
    'Reading image dimensions',
    signal,
  );
}

export async function indexSource(
  source: Source,
  options: ScanOptions = {},
  previous?: Manga,
  sort: Manga['sort'] = 'natural',
  targetId?: string,
) {
  assertSourceLimits(source);
  const resolvedTargetId = targetId ?? previous?.id;
  if (resolvedTargetId && !options.folderRefresh) stopBackground(resolvedTargetId);

  if (desktopAPI.isDesktop && desktopAPI.indexTitle && source.localPath) {
    alive(options.signal);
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
          previous,
          targetId: resolvedTargetId,
          title: confirmedTitle,
          jobId,
          signal: options.signal,
        },
        (progress) => {
          alive(options.signal);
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
      alive(options.signal);

      const m: Manga = {
        id: dto.id,
        title: confirmedTitle || dto.title,
        slug: dto.slug,
        localPath: dto.localPath,
        lastChapter: dto.lastChapter,
        addedAt: dto.addedAt,
        updatedAt: dto.updatedAt,
        revision: dto.revision,
        sort: dto.sort as 'natural' | 'name' | 'reverse',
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

      alive(options.signal);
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

  const issues = [...source.issues];
  const grouped = new Map<string, Page[]>();
  const oldPages = new Map<string, Page>();
  let checkpoint = performance.now();
  for (const chapter of previous?.chapters ?? []) {
    for (const page of chapter.pages) oldPages.set(page.path, page);
    if (!options.folderRefresh && performance.now() - checkpoint >= 8) {
      await tick();
      alive(options.signal);
      checkpoint = performance.now();
    }
  }
  let reused = 0;
  const request = { paths: Array.from(source.files.keys()), sort };
  const plan = options.folderRefresh
    ? await buildIndexPlan(request)
    : await planInWorker(request, options.signal);
  const coverEntry = plan.coverPath ? source.files.get(plan.coverPath) : undefined;
  const chapterNames = plan.chapters.map((chapter) => chapter.name);
  for (const { name, paths } of plan.chapters) {
    const pages: Page[] = [];
    for (const path of paths) {
      if (!options.folderRefresh && performance.now() - checkpoint >= 8) {
        await tick();
        alive(options.signal);
        checkpoint = performance.now();
      }
      const cached = oldPages.get(path);
      const entry = source.files.get(path);
      const known = entry instanceof File ? entry : undefined;
      const unchanged = Boolean(
        cached &&
        !cached.dimensionsPending &&
        options.folderRefresh !== 'hard' &&
        (options.folderRefresh === 'startup' ||
          (known && cached.size === known.size && cached.modified === known.lastModified)),
      );
      pages.push({
        name: path.slice(path.lastIndexOf('/') + 1),
        path,
        width: cached?.width ?? 800,
        height: cached?.height ?? 1200,
        size: known?.size ?? cached?.size,
        modified: known?.lastModified ?? cached?.modified,
        dimensionsPending: !unchanged,
      });
    }
    grouped.set(name, pages);
  }
  const initial = options.folderRefresh
    ? chapterNames.flatMap((name) => grouped.get(name)!.filter((page) => page.dimensionsPending))
    : previous
      ? chapterNames.slice(0, limits.warmChapters).flatMap((name) => grouped.get(name)!)
      : [];
  let done = 0;
  let lastYield = performance.now();
  options.update?.({
    phase: 'index',
    done,
    total: initial.length,
    title: source.title + ' · first ' + limits.warmChapters + ' chapters',
  });
  const failed = new Set<string>();
  await pooled(
    initial,
    async (page) => {
      try {
        const entry = source.files.get(page.path)!;
        const staged = scanned.get(entry);
        const measured = staged ? await staged : undefined;
        const f = measured?.file || (await readFile(entry));
        alive(options.signal);
        if (!f.size) throw new Error('Empty file.');
        const cached = oldPages.get(page.path);
        let size;
        if (options.folderRefresh) size = await readBackgroundDimensions(f, options.signal);
        else if (measured) size = measured;
        else if (
          cached &&
          !cached.dimensionsPending &&
          cached.size === f.size &&
          cached.modified === f.lastModified
        ) {
          size = cached;
          reused++;
        } else size = await dimensions(f, options.signal);
        assertImageDimensions(size.width, size.height);
        Object.assign(page, {
          width: size.width,
          height: size.height,
          size: f.size,
          modified: f.lastModified,
          dimensionsPending: false,
        });
      } catch (e) {
        alive(options.signal);
        if (!options.folderRefresh) {
          issues.push({ path: page.path, reason: errorMessage(e) });
          failed.add(page.path);
        }
      }
      done++;
      const now = performance.now();
      if (
        !options.folderRefresh &&
        (done % 8 === 0 || done === initial.length || now - lastYield >= 10)
      ) {
        lastYield = now;
        options.update?.({
          phase: 'index',
          done,
          total: initial.length,
          title: source.title + ' · first ' + limits.warmChapters + ' chapters',
        });
        await tick();
      }
    },
    options.signal,
    options.folderRefresh ? 1 : undefined,
  );
  if (failed.size) {
    for (const [name, pages] of grouped) {
      const kept = pages.filter((p) => !failed.has(p.path));
      if (kept.length) grouped.set(name, kept);
      else grouped.delete(name);
    }
  }

  if (options.folderRefresh && previous) {
    const latest = await getMangaIdb(previous.id, false);
    if (
      !latest ||
      latest.revision !== previous.revision ||
      latest.updatedAt !== previous.updatedAt
    ) {
      throw new Error(
        'The saved title changed during indexing. Retry to preserve the latest changes.',
      );
    }
    previous = latest;
  }

  const previousChapters = new Map(previous?.chapters.map((chapter) => [chapter.name, chapter]));
  const chapters: Manga['chapters'] = [];
  checkpoint = performance.now();
  for (const name of chapterNames) {
    const candidates = grouped.get(name);
    if (!candidates) continue;
    if (!options.folderRefresh && performance.now() - checkpoint >= 8) {
      await tick();
      alive(options.signal);
      checkpoint = performance.now();
    }
    const pages = candidates;
    const old = previousChapters.get(name) ?? chapterMatch(name, pages, previous);
    const wasRead = () => {
      const oldNames = new Set(old?.pages.map((page) => page.name));
      return pages.every((page) => oldNames.has(page.name));
    };
    chapters.push({
      name,
      pages,
      read: Boolean(old?.read && (options.folderRefresh || wasRead())),
      position: matchingPosition(old?.position, pages, old?.pages),
      bookmarks: (old?.bookmarks || [])
        .map((p) => matchingPosition(p, pages, old?.pages)!)
        .filter(Boolean),
    });
  }
  if (!chapters.length)
    throw new Error(
      issues.length
        ? `No readable pages. ${issues[0].path}: ${issues[0].reason}`
        : 'No image pages found in this selection.',
    );
  const cover = previous?.cover;
  const mangaId = previous?.id || generateUUID();
  alive(options.signal);
  const oldChapter = previous?.chapters[previous.lastChapter];
  const oldName = oldChapter?.name;
  let lastChapter = chapters.findIndex((c) => c.name === oldName);
  if (lastChapter < 0 && oldChapter)
    lastChapter = chapters.findIndex(
      (c) =>
        c.position?.path &&
        oldChapter.pages.some((p) => p.name === c.position?.path?.split('/').at(-1)),
    );
  const m: Manga = {
    id: mangaId,
    title: source.title.trim(),
    chapters,
    handle: source.handle,
    localPath: source.localPath,
    imageCount: source.files.size,
    cover,
    lastChapter: Math.max(0, lastChapter),
    addedAt: previous?.addedAt || Date.now(),
    updatedAt: Date.now(),
    sort,
  };
  alive(options.signal);
  if (options.folderRefresh) {
    await saveMangaIdb(m, previous);
    stopBackground(m.id);
  } else await saveManga(m);
  if (!source.handle && !source.localPath) sessionFiles.set(m.id, source.files);
  else sessionFiles.delete(m.id);
  if (!cover && !desktopAPI.isDesktop && !options.folderRefresh) {
    const firstPage = source.files.get(chapters[0].pages[0].path);
    const candidates = [...new Set([coverEntry, firstPage])].filter(
      (entry): entry is SourceFile => entry !== undefined,
    );
    void cacheImportedCover(m, candidates).catch(() => {});
  }
  return { m, issues, reused };
}

async function cacheImportedCover(manga: Manga, candidates: SourceFile[]) {
  for (const entry of candidates) {
    const cover = await readFile(entry)
      .then((file) => thumbnail(file))
      .catch(() => undefined);
    if (!cover) continue;
    const tx = (await db).transaction(['summaries', 'covers'], 'readwrite');
    const summary = await tx.objectStore('summaries').get(manga.id);
    const current = summary?.revision === manga.revision && summary?.updatedAt === manga.updatedAt;
    if (current) await tx.objectStore('covers').put(cover, manga.id);
    await tx.done;
    if (current) broadcastSync({ type: 'library', id: manga.id });
    return;
  }
}

export async function prepareChapter(m: Manga, index: number, options: PrepareChapterOptions = {}) {
  const chapter = m.chapters[index];
  if (!chapter) return [];
  const database = typeof indexedDB !== 'undefined' && !desktopAPI.isDesktop ? await db : undefined;
  const cached = database ? ((await database.get('manga', m.id)) as Manga | undefined) : undefined;
  alive(options.signal);
  const savedChapter =
    cached?.updatedAt === m.updatedAt || cached?.chapters[index]?.name === chapter.name
      ? cached.chapters[index]
      : undefined;
  const savedMap = new Map(savedChapter?.pages.map((p) => [p.path, p]));
  const pages = chapter.pages.map((p) => {
    const hit = savedMap.get(p.path);
    if (hit && !hit.dimensionsPending) {
      setSessionDimension(`${m.id}:${p.path}`, { width: hit.width, height: hit.height });
      return { ...hit };
    }
    const sessionHit = sessionDimensions.get(`${m.id}:${p.path}`);
    if (sessionHit) {
      return { ...p, ...sessionHit, dimensionsPending: false };
    }
    return { ...p };
  });
  const pending = pages.filter((p) => p.dimensionsPending);
  if (!pending.length) {
    m.chapters[index] = { ...chapter, pages };
    return [];
  }

  if (desktopAPI.isDesktop && desktopAPI.prepareChapter) {
    const dto = await desktopAPI.prepareChapter(
      m.id,
      index,
      (prog) => {
        alive(options.signal);
        options.update?.({
          phase: 'index',
          done: prog.done,
          total: prog.total,
          title: chapter.name,
        });
      },
      options.signal,
    );
    alive(options.signal);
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

  const issues = await measurePendingPages(m, chapter.name, pending, options);
  alive(options.signal);
  m.chapters[index] = { ...chapter, pages };
  if (desktopAPI.isDesktop) {
    await saveManga(m);
  } else if (database) {
    const tx = database.transaction('manga', 'readwrite');
    const stored = (await tx.store.get(m.id)) as unknown as Manga | undefined;
    if (
      stored &&
      stored.updatedAt === m.updatedAt &&
      (m.revision === undefined || stored.revision === m.revision) &&
      stored.chapters[index]?.name === chapter.name
    ) {
      stored.chapters[index].pages = pages;
      await tx.store.put(stored as unknown as Omit<Manga, 'cover'>);
    }
    await tx.done;
  }
  return issues;
}

async function measurePendingPages(
  m: Manga,
  chapterName: string,
  pending: Page[],
  options: PrepareChapterOptions,
  concurrency = getDecodeConcurrency(),
) {
  const issues: Issue[] = [];
  let done = 0;
  let lastYield = performance.now();
  await pooled(
    pending,
    async (page) => {
      try {
        if (desktopAPI.isDesktop && desktopAPI.getImageDimensions && m.localPath) {
          const sep = m.localPath.includes('\\') ? '\\' : '/';
          const absPath = m.localPath.replace(/[\\/]+$/, '') + sep + page.path.split('/').join(sep);
          const dim = await desktopAPI.getImageDimensions(absPath);
          if (dim && dim.width > 0 && dim.height > 0) {
            assertImageDimensions(dim.width, dim.height);
            Object.assign(page, dim, { dimensionsPending: false });
            setSessionDimension(`${m.id}:${page.path}`, {
              width: dim.width,
              height: dim.height,
            });
            done++;
            const now = performance.now();
            if (done % 8 === 0 || done === pending.length || now - lastYield >= 10) {
              lastYield = now;
              options.update?.({
                phase: 'index',
                done,
                total: pending.length,
                title: chapterName,
              });
              await tick();
            }
            return;
          }
        }
        const file = await fileFor(m, page);
        alive(options.signal);
        if (!file.size) throw new Error('Empty file.');
        const size = await (typeof window === 'undefined'
          ? readBackgroundDimensions(file, options.signal)
          : dimensions(file, options.signal));
        assertImageDimensions(size.width, size.height);
        Object.assign(page, size, {
          size: file.size,
          modified: file.lastModified,
          dimensionsPending: false,
        });
        setSessionDimension(`${m.id}:${page.path}`, { width: size.width, height: size.height });
      } catch (e) {
        alive(options.signal);
        issues.push({ path: page.path, reason: errorMessage(e) });
      }
      done++;
      const now = performance.now();
      if (done % 8 === 0 || done === pending.length || now - lastYield >= 10) {
        lastYield = now;
        options.update?.({ phase: 'index', done, total: pending.length, title: chapterName });
        await tick();
      }
    },
    options.signal,
    concurrency,
  );
  return issues;
}

interface BackgroundJob {
  priorityChapter?: number;
  controller: AbortController;
}

type PreparedChapter = {
  index: number;
  name: string;
  pages: { index: number; page: Page }[];
};

const BACKGROUND_CHAPTERS_PER_WRITE = 16;
const BACKGROUND_PAGES_PER_WRITE = 512;

async function saveBackgroundDimensions(
  manga: Manga,
  prepared: PreparedChapter[],
  signal: AbortSignal,
): Promise<boolean> {
  if (!prepared.length) return true;
  alive(signal);
  const tx = (await db).transaction('manga', 'readwrite');
  const stored = await tx.store.get(manga.id);
  if (
    signal.aborted ||
    !stored ||
    stored.updatedAt !== manga.updatedAt ||
    (manga.revision !== undefined && stored.revision !== manga.revision)
  ) {
    await tx.done;
    return false;
  }

  let changed = false;
  for (const update of prepared) {
    const chapter = stored.chapters[update.index];
    if (chapter?.name !== update.name) continue;
    for (const { index, page } of update.pages) {
      const saved = chapter.pages[index];
      if (saved?.path === page.path && saved.dimensionsPending) {
        chapter.pages[index] = page;
        changed = true;
      }
    }
  }
  if (changed) await tx.store.put(stored);
  await tx.done;
  return true;
}

function computeChapterIndexOrder(chapterCount: number, priority?: number): number[] {
  if (chapterCount <= 0) return [];
  const order: number[] = [];
  const visited = new Uint8Array(chapterCount);
  if (priority !== undefined && priority >= 0 && priority < chapterCount) {
    order.push(priority);
    visited[priority] = 1;
    for (let step = 1; step <= 10; step++) {
      if (priority + step < chapterCount && !visited[priority + step]) {
        order.push(priority + step);
        visited[priority + step] = 1;
      }
      if (priority >= step && !visited[priority - step]) {
        order.push(priority - step);
        visited[priority - step] = 1;
      }
    }
  }
  for (let i = 0; i < chapterCount; i++) {
    if (!visited[i]) {
      order.push(i);
      visited[i] = 1;
    }
  }
  return order;
}

const backgroundJobs = new Map<string, BackgroundJob>();
let backgroundRunning = false;
let backgroundRetry: ReturnType<typeof setTimeout> | undefined;

function clearBackgroundRetry() {
  clearTimeout(backgroundRetry);
  backgroundRetry = undefined;
}

export function stopBackground(id: string) {
  backgroundJobs.get(id)?.controller.abort();
  backgroundJobs.delete(id);
  if (backgroundJobs.size === 0) clearBackgroundRetry();
}

export function stopAllBackground() {
  for (const job of backgroundJobs.values()) {
    job.controller.abort();
  }
  backgroundJobs.clear();
  clearBackgroundRetry();
}

onMangaDelete((id) => {
  if (id) {
    stopBackground(id);
    clearSessionDimensions(id);
  } else {
    stopAllBackground();
    clearSessionDimensions();
  }
});

export function scheduleBackground(manga: Manga, priorityChapter?: number) {
  if (!manga.chapters.some((c) => c.pages.some((p) => p.dimensionsPending))) return;
  const existing = backgroundJobs.get(manga.id);
  if (existing) {
    if (priorityChapter !== undefined) {
      existing.priorityChapter = priorityChapter;
    }
    return;
  }
  if (backgroundJobs.size >= limits.queuedJobs) return;
  backgroundJobs.set(manga.id, {
    priorityChapter,
    controller: new AbortController(),
  });
  void drainBackground();
}

async function runDrainPass() {
  const active = new Set<string>();
  const run = async () => {
    while (backgroundJobs.size) {
      let entry;
      for (const pair of backgroundJobs) {
        if (!active.has(pair[0])) {
          entry = pair;
          break;
        }
      }
      if (!entry) return;
      const [id, job] = entry;
      active.add(id);
      try {
        const initial = await getManga(id);
        if (!initial) continue;
        const signal = job.controller.signal;
        const order = computeChapterIndexOrder(initial.chapters.length, job.priorityChapter);
        let prepared: PreparedChapter[] = [];
        let preparedPages = 0;
        for (const i of order) {
          alive(signal);
          const chapter = initial.chapters[i];
          if (!chapter?.pages.some((page) => page.dimensionsPending)) continue;
          await new Promise<void>((r) => setTimeout(r, 50));
          alive(signal);
          if (!(await access(initial))) break;

          const pending: PreparedChapter['pages'] = [];
          chapter.pages.forEach((page, index) => {
            if (page.dimensionsPending) pending.push({ index, page: { ...page } });
          });
          await measurePendingPages(
            initial,
            chapter.name,
            pending.map(({ page }) => page),
            { signal },
            1,
          );
          const pages = pending.filter(({ page }) => !page.dimensionsPending);
          if (!pages.length) continue;

          prepared.push({ index: i, name: chapter.name, pages });
          preparedPages += pages.length;
          if (
            prepared.length >= BACKGROUND_CHAPTERS_PER_WRITE ||
            preparedPages >= BACKGROUND_PAGES_PER_WRITE
          ) {
            if (!(await saveBackgroundDimensions(initial, prepared, signal))) {
              prepared = [];
              break;
            }
            prepared = [];
            preparedPages = 0;
          }
        }
        await saveBackgroundDimensions(initial, prepared, signal);
      } catch {
        /* Interrupted jobs remain pending in saved metadata and can resume later. */
      } finally {
        active.delete(id);
        if (backgroundJobs.get(id) === job) backgroundJobs.delete(id);
      }
    }
  };
  await Promise.all([run(), run()]);
}

async function drainBackground() {
  if (backgroundRunning || backgroundRetry !== undefined) return;
  backgroundRunning = true;
  let lockBusy = false;
  try {
    if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
      await navigator.locks.request('manga-reader:bg-prep', { ifAvailable: true }, async (lock) => {
        if (!lock) {
          lockBusy = true;
          return;
        }
        await runDrainPass();
      });
    } else {
      await runDrainPass();
    }
  } catch {
    lockBusy = true;
  } finally {
    backgroundRunning = false;
    if (backgroundJobs.size) {
      backgroundRetry = setTimeout(
        () => {
          backgroundRetry = undefined;
          void drainBackground();
        },
        lockBusy ? 1000 : 0,
      );
    }
  }
}

async function reindexSavedFolder(manga: Manga, mode: 'hard' | 'startup') {
  if (!manga.handle) throw new Error('The saved folder is unavailable.');
  const source = await fromHandle(manga.handle);
  if (source.issues.length) {
    throw new Error(`Could not fully scan the folder. ${source.issues[0].reason}`);
  }
  if (mode === 'startup') {
    const oldPaths = new Set(
      manga.chapters.flatMap((chapter) => chapter.pages.map((page) => page.path)),
    );
    const hasNewPages = Array.from(source.files.keys()).some(
      (path) =>
        !oldPaths.has(path) &&
        (source.files.size === 1 || path.includes('/') || !/^(thumbnail|cover)\./i.test(path)),
    );
    if (!hasNewPages) return manga;
  }
  const result = await indexSource(
    { ...source, title: manga.title },
    { folderRefresh: mode },
    manga,
    manga.sort,
  );
  return result.m;
}

export async function refreshSavedFolder(
  id: string,
  mode: 'hard' | 'startup',
  expectedHandle?: Directory,
) {
  let manga = await getMangaIdb(id, false);
  if (mode === 'hard') {
    if (!expectedHandle || !manga?.handle || !(await manga.handle.isSameEntry(expectedHandle))) {
      throw new Error('The saved folder changed. Reopen the library and retry.');
    }
    manga = await reindexSavedFolder(manga, mode);
    return;
  }
  if (!manga || !manga.handle || !(await access(manga))) return;
  const previous = manga;
  manga = await reindexSavedFolder(manga, mode);
  if (manga === previous) scheduleBackground(manga);
}
