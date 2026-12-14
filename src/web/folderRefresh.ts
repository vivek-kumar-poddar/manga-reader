import type { Directory, Manga } from '../model';
import { scheduleBackground } from './importScan';
import { getMangaIdb, listLibrary } from './storage';

export type FolderRefreshRequest = {
  id: string;
  mode: 'hard' | 'startup';
  handle?: Directory;
};

let worker: Worker | undefined;
let queue = Promise.resolve();
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function refreshInWorker(request: FolderRefreshRequest): Promise<void> {
  const run = queue
    .then(
      () =>
        new Promise<boolean>((resolve, reject) => {
          clearTimeout(idleTimer);
          const current = (worker ??= new Worker(
            new URL('./folderRefreshWorker.ts', import.meta.url),
            {
              type: 'module',
            },
          ));
          let stallTimer: ReturnType<typeof setTimeout> | undefined;
          const cleanup = () => {
            clearTimeout(stallTimer);
            current.onerror = current.onmessageerror = current.onmessage = null;
          };
          const fail = (
            message = 'The folder refresh worker could not run. Try refreshing again.',
          ) => {
            cleanup();
            worker = undefined;
            current.terminate();
            reject(new Error(message));
          };
          const watchProgress = () => {
            clearTimeout(stallTimer);
            stallTimer = setTimeout(
              () => fail('Folder refresh stalled. Try refreshing again.'),
              300_000,
            );
          };
          const onError = (event: Event) => {
            event.preventDefault();
            fail();
          };
          current.onerror = onError;
          current.onmessageerror = onError;
          current.onmessage = ({ data }: MessageEvent<FolderRefreshResponse>) => {
            if (data.progress) {
              watchProgress();
              return;
            }
            cleanup();
            idleTimer = setTimeout(() => {
              current.terminate();
              worker = undefined;
            }, 15_000);
            if (data.error) reject(new Error(data.error));
            else resolve(data.resumeIndexing === true);
          };
          try {
            watchProgress();
            current.postMessage(request);
          } catch {
            fail();
          }
        }),
    )
    .then(async (resumeIndexing) => {
      if (!resumeIndexing) return;
      const manga = await getMangaIdb(request.id, false);
      if (manga) scheduleBackground(manga);
    });
  queue = run.catch(() => {});
  return run;
}

export type FolderRefreshResponse = { error?: string; resumeIndexing?: boolean; progress?: true };

export async function refreshFolder(item: Pick<Manga, 'id' | 'handle'>) {
  if (!item.handle || (await item.handle.requestPermission({ mode: 'read' })) !== 'granted') {
    throw new Error('Allow access to the saved folder to refresh it.');
  }
  await refreshInWorker({ id: item.id, mode: 'hard', handle: item.handle });
}

export async function resumeBackground(mangaId?: string) {
  if (mangaId !== undefined) {
    await refreshInWorker({ id: mangaId, mode: 'startup' });
    return;
  }
  for (const item of await listLibrary()) {
    if (!item.handle) continue;
    await refreshInWorker({ id: item.id, mode: 'startup' });
  }
}
