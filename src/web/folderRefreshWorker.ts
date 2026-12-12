import { refreshSavedFolder } from './importScan';
import type { FolderRefreshRequest, FolderRefreshResponse } from './folderRefresh';

self.onmessage = async ({ data }: MessageEvent<FolderRefreshRequest>) => {
  let lastProgress = -Infinity;
  const refresh = () =>
    refreshSavedFolder(data.id, data.mode, data.handle, () => {
      const now = performance.now();
      if (now - lastProgress < 1000) return;
      lastProgress = now;
      self.postMessage({ progress: true } satisfies FolderRefreshResponse);
    });
  try {
    // Bound scans and disk reads across tabs sharing this origin.
    const resumeIndexing = navigator.locks
      ? await navigator.locks.request('manga-reader:folder-refresh', refresh)
      : await refresh();
    self.postMessage({ resumeIndexing } satisfies FolderRefreshResponse);
  } catch (error) {
    if (data.mode === 'startup') {
      console.warn('Could not check manga folder at startup.', error);
      self.postMessage({});
    } else {
      self.postMessage({ error: error instanceof Error ? error.message : String(error) });
    }
  }
};
