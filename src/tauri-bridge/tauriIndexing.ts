import { Channel } from '@tauri-apps/api/core';
import { invokeCommand } from './runtime';
import { parseFsError } from './errors';
import { cancelScan } from './tauriFs';
import type {
  IndexTitleOptions,
  IndexScanProgress,
  IndexTitleDto,
  PrepareChapterDto,
  DesktopImportPlanResponse,
  DesktopImportPlanInput,
  BatchImportReportDto,
  DesktopSourceDiscoveryDto,
} from './types';

async function invokeWithProgressChannel<T>(options: {
  jobPrefix: string;
  jobId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: IndexScanProgress) => void;
  cancelledSnippet?: string;
  invokeFn: (channel: Channel<IndexScanProgress>, resolvedJobId?: string) => Promise<T>;
}): Promise<T> {
  const {
    jobPrefix,
    jobId: explicitJobId,
    signal,
    onProgress,
    cancelledSnippet = 'Indexing cancelled',
    invokeFn,
  } = options;

  if (signal?.aborted) {
    throw new DOMException('The operation was aborted', 'AbortError');
  }

  const resolvedJobId =
    explicitJobId ?? (signal ? `${jobPrefix}-${Math.random().toString(36).slice(2)}` : undefined);

  const channel = new Channel<IndexScanProgress>();
  let abortHandler: (() => void) | undefined;
  if (signal && resolvedJobId) {
    abortHandler = () => {
      void cancelScan(resolvedJobId);
    };
    signal.addEventListener('abort', abortHandler, { once: true });
  }

  if (onProgress) {
    channel.onmessage = (progress) => {
      if (signal?.aborted) {
        if (resolvedJobId) void cancelScan(resolvedJobId);
        return;
      }
      onProgress(progress);
    };
  }

  try {
    return await invokeFn(channel, resolvedJobId);
  } catch (err) {
    const fsErr = parseFsError(err);
    if (
      fsErr?.code === 'Cancelled' ||
      (typeof err === 'string' && err.includes(cancelledSnippet)) ||
      (err instanceof Error && err.message.includes(cancelledSnippet))
    ) {
      throw new DOMException('The operation was aborted', 'AbortError');
    }
    throw err;
  } finally {
    if (abortHandler && signal) {
      signal.removeEventListener('abort', abortHandler);
    }
    channel.onmessage = () => {};
  }
}

export async function indexTitle(
  root: string,
  options?: IndexTitleOptions,
  onProgress?: (progress: IndexScanProgress) => void,
): Promise<IndexTitleDto> {
  return await invokeWithProgressChannel({
    jobPrefix: 'index',
    jobId: options?.jobId,
    signal: options?.signal,
    onProgress,
    invokeFn: (channel, jobId) =>
      invokeCommand('index_title', {
        root,
        options: options
          ? {
              sort: options.sort,
              warmChapters: options.warmChapters,
              jobId,
              title: options.title,
              targetId: options.targetId ?? options.previous?.id,
              previous: options.previous
                ? {
                    id: options.previous.id,
                    title: options.previous.title,
                    slug: options.previous.slug,
                    lastChapter: options.previous.lastChapter,
                    addedAt: options.previous.addedAt,
                    revision: options.previous.revision,
                    chapters: options.previous.chapters.map((c) => ({
                      name: c.name,
                      read: c.read,
                      position: c.position,
                      bookmarks: c.bookmarks,
                      pages: c.pages.map((p) => ({
                        name: p.name,
                        path: p.path,
                        width: p.width,
                        height: p.height,
                        size: p.size,
                        modified: p.modified,
                        dimensionsPending: p.dimensionsPending,
                      })),
                    })),
                  }
                : undefined,
            }
          : undefined,
        onProgress: channel,
      } as any),
  });
}

export async function prepareChapter(
  mangaId: string,
  chapterIndex: number,
  onProgress?: (progress: IndexScanProgress) => void,
  signal?: AbortSignal,
): Promise<PrepareChapterDto> {
  return await invokeWithProgressChannel({
    jobPrefix: 'prep',
    signal,
    onProgress,
    invokeFn: (channel, jobId) =>
      invokeCommand('prepare_chapter', {
        mangaId,
        chapterIndex,
        jobId,
        onProgress: channel,
      }),
  });
}

export async function planDesktopImport(
  rootPath: string,
  splitCollection: boolean,
  targetId?: string,
  targetOverrides?: Record<string, string | null>,
): Promise<DesktopImportPlanResponse> {
  return await invokeCommand('plan_desktop_import', {
    rootPath,
    splitCollection,
    targetId,
    targetOverrides,
  });
}

export async function runDesktopImport(
  plans: DesktopImportPlanInput[],
  options?: {
    jobId?: string;
    signal?: AbortSignal;
    onProgress?: (progress: IndexScanProgress) => void;
  },
): Promise<BatchImportReportDto> {
  return await invokeWithProgressChannel({
    jobPrefix: 'batch',
    jobId: options?.jobId,
    signal: options?.signal,
    onProgress: options?.onProgress,
    invokeFn: (channel, jobId) =>
      invokeCommand('run_desktop_import', {
        plans,
        jobId,
        onProgress: channel,
      }),
  });
}

export function discardDesktopDiscovery(folderPaths: string[]): Promise<void> {
  return invokeCommand('discard_desktop_discovery', { folderPaths });
}

export async function discoverDesktopSource(
  folderPath: string,
  options?: {
    scanId?: string;
    signal?: AbortSignal;
    onProgress?: (progress: IndexScanProgress) => void;
  },
): Promise<DesktopSourceDiscoveryDto> {
  return await invokeWithProgressChannel({
    jobPrefix: 'discover',
    jobId: options?.scanId,
    signal: options?.signal,
    onProgress: options?.onProgress,
    cancelledSnippet: 'cancelled',
    invokeFn: (channel, scanId) =>
      invokeCommand('discover_desktop_source', {
        folderPath,
        scanId,
        onProgress: channel,
      }),
  });
}

export async function scheduleBackground(
  mangaId: string,
  priorityChapter?: number,
): Promise<boolean> {
  try {
    return await invokeCommand('schedule_background', { mangaId, priorityChapter });
  } catch {
    return false;
  }
}

export async function stopBackground(mangaId: string): Promise<void> {
  try {
    await invokeCommand('stop_background', { mangaId });
  } catch {}
}

export async function stopAllBackground(): Promise<void> {
  try {
    await invokeCommand('stop_all_background');
  } catch {}
}

export async function resumeBackground(): Promise<number> {
  try {
    return await invokeCommand('resume_background');
  } catch {
    return 0;
  }
}
