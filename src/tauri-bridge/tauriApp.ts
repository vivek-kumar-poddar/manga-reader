import { Channel, Resource, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { invokeCommand, releaseFailedChannel } from './runtime';
import type {
  DesktopUpdateInfo,
  StorageStats,
  DiagnosticInputPayload,
  DiagnosticRecordPayload,
  SortableSummary,
} from './types';
import type { Page, GeometryOptions, PageOffset, WindowRange, Settings } from '../model';

export function setProgressBar(progress: number): void {
  try {
    void invokeCommand('set_progress_bar', { progress }).catch((err) => {
      console.warn('Tauri setProgressBar failed:', err);
    });
  } catch (err) {
    console.warn('Tauri setProgressBar failed:', err);
  }
}

export async function showMainWindow(): Promise<boolean> {
  try {
    await invokeCommand('show_main_window');
    return true;
  } catch (err) {
    console.warn('Tauri showMainWindow failed:', err);
    return false;
  }
}

export async function recordOpenedRoot(rootPath: string): Promise<string[]> {
  try {
    return await invokeCommand('record_opened_root', { rootPath });
  } catch (err) {
    console.warn('Tauri recordOpenedRoot failed for', rootPath, err);
    return [];
  }
}

export function onDragDrop(callback: (paths: string[]) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  let unlistenNative: (() => void) | undefined;
  let unlistenTauri: (() => void) | undefined;
  let active = true;

  if (typeof (window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ !== 'object') {
    (window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: () => {},
    };
  }

  void listen<string[]>('native-drag-drop', (event) => {
    if (!active) return;
    const paths = event.payload;
    if (Array.isArray(paths) && paths.length > 0) {
      callback(paths);
    }
  })
    .then((un) => {
      if (!active) {
        try {
          void un();
        } catch {}
      } else {
        unlistenNative = un;
      }
    })
    .catch(() => {});

  void listen<{ paths?: string[] }>('tauri://drag-drop', (event) => {
    if (!active) return;
    const paths = event.payload?.paths;
    if (Array.isArray(paths) && paths.length > 0) {
      callback(paths);
    }
  })
    .then((un) => {
      if (!active) {
        try {
          void un();
        } catch {}
      } else {
        unlistenTauri = un;
      }
    })
    .catch(() => {});

  return () => {
    active = false;
    try {
      unlistenNative?.();
    } catch {}
    try {
      unlistenTauri?.();
    } catch {}
  };
}

function acquireUpdate() {
  return invoke<(DesktopUpdateInfo & { rid: number }) | null>('plugin:updater|check');
}

export async function checkForUpdate(): Promise<DesktopUpdateInfo | null> {
  const update = await acquireUpdate();
  if (!update) return null;
  const { rid, ...info } = update;
  await new Resource(rid).close();
  return info;
}

export async function installUpdate(): Promise<void> {
  const update = await acquireUpdate();
  if (!update) return;
  const resource = new Resource(update.rid);
  let onEvent: Channel | undefined;
  try {
    onEvent = new Channel();
    await invoke('plugin:updater|download_and_install', {
      rid: resource.rid,
      onEvent,
    });
  } catch (error) {
    if (onEvent) releaseFailedChannel(onEvent);
    throw error;
  } finally {
    await resource.close();
  }
}

export async function getStorageStats(): Promise<StorageStats> {
  return invokeCommand('get_storage_stats', {});
}

export async function saveFileDialog(
  defaultName: string,
  content: string,
  reportRid?: number,
): Promise<boolean> {
  return invokeCommand('save_file_dialog', { defaultName, content, reportRid });
}

export async function exportBackupToFile(): Promise<boolean> {
  return invokeCommand('export_backup_to_file', {});
}

export async function importBackupFromFile(): Promise<Settings | null> {
  return invokeCommand('import_backup_from_file', {});
}

export async function recordDiagnostic(
  entry: DiagnosticInputPayload,
): Promise<DiagnosticRecordPayload | null> {
  try {
    return await invokeCommand('record_diagnostic', { entry });
  } catch {
    return null;
  }
}

export async function getDiagnostics(): Promise<DiagnosticRecordPayload[]> {
  try {
    return await invokeCommand('get_diagnostics');
  } catch {
    return [];
  }
}

export async function computeOffsets(
  pages: Array<Pick<Page, 'width' | 'height'>>,
  options: GeometryOptions,
  measuredHeights?: Record<number, number>,
): Promise<PageOffset[]> {
  return invokeCommand('compute_offsets', {
    pages: pages.map((p) => ({ width: p.width, height: p.height })),
    options,
    measuredHeights,
  });
}

export async function getWindowRange(
  offsets: PageOffset[],
  scrollY: number,
  viewportHeight: number,
  bufferScreenCount?: number,
  threshold?: number,
): Promise<WindowRange> {
  return invokeCommand('get_window_range', {
    offsets,
    scrollY,
    viewportHeight,
    bufferScreenCount,
    threshold,
  });
}

export async function sortLibraryEntries(
  entries: SortableSummary[],
  shelfSort?: Settings['shelfSort'],
): Promise<string[]> {
  try {
    const res = await invokeCommand('sort_library_entries', {
      entries,
      shelfSort,
    });
    return Array.isArray(res) ? res : entries.map((e) => e.id);
  } catch (err) {
    console.warn('Tauri sortLibraryEntries failed, falling back to identity order:', err);
    return entries.map((e) => e.id);
  }
}
