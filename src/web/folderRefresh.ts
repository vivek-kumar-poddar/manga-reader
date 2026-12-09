import type { Directory, Manga } from '../model';
import { listLibrary } from './storage';

export type FolderRefreshRequest = {
  id: string;
  mode: 'hard' | 'startup';
  handle?: Directory;
};

let worker: Worker | undefined;
let queue = Promise.resolve();

function refreshInWorker(request: FolderRefreshRequest): Promise<void> {
  const run = queue.then(
    () =>
      new Promise<void>((resolve, reject) => {
        const current = (worker ??= new Worker(
          new URL('./folderRefreshWorker.ts', import.meta.url),
          {
            type: 'module',
          },
        ));
        const fail = (event: Event) => {
          event.preventDefault();
          worker = undefined;
          current.terminate();
          reject(new Error('The folder refresh worker could not run. Try refreshing again.'));
        };
        current.onerror = fail;
        current.onmessageerror = fail;
        current.onmessage = ({ data }: MessageEvent<{ error?: string }>) => {
          if (data.error) reject(new Error(data.error));
          else resolve();
        };
        current.postMessage(request);
      }),
  );
  queue = run.catch(() => {});
  return run;
}

export async function refreshFolder(item: Pick<Manga, 'id' | 'handle'>) {
  if (!item.handle || (await item.handle.requestPermission({ mode: 'read' })) !== 'granted') {
    throw new Error('Allow access to the saved folder to refresh it.');
  }
  await refreshInWorker({ id: item.id, mode: 'hard', handle: item.handle });
}

export async function resumeBackground() {
  for (const item of await listLibrary()) {
    if (!item.handle) continue;
    await refreshInWorker({ id: item.id, mode: 'startup' });
  }
}
