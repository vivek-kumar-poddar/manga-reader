import { refreshSavedFolder } from './importScan';
import type { FolderRefreshRequest } from './folderRefresh';

self.onmessage = async ({ data }: MessageEvent<FolderRefreshRequest>) => {
  const refresh = () => refreshSavedFolder(data.id, data.mode, data.handle);
  try {
    // Bound scans and disk reads across tabs sharing this origin.
    if (navigator.locks) {
      await navigator.locks.request('manga-reader:folder-refresh', refresh);
    } else {
      await refresh();
    }
    self.postMessage({});
  } catch (error) {
    if (data.mode === 'startup') {
      console.warn('Could not check manga folder at startup.', error);
      self.postMessage({});
    } else {
      self.postMessage({ error: error instanceof Error ? error.message : String(error) });
    }
  }
};
