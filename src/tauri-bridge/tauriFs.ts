import { listen } from '@tauri-apps/api/event';
import { convertFileSrc as tauriConvertFileSrc } from '@tauri-apps/api/core';
import { invokeCommand, isTauri } from './runtime';
import { parseFsError } from './errors';
import type { ListFolderOptions, LibraryDiscovery, ScanProgress } from './types';

export async function selectFolder(): Promise<string | null> {
  try {
    const selected = await invokeCommand('select_folder');
    return selected ?? null;
  } catch (err) {
    console.error('Tauri selectFolder failed:', parseFsError(err) ?? err);
    return null;
  }
}

export async function discoverLibrary(
  folderPath: string,
  options?: ListFolderOptions,
): Promise<LibraryDiscovery | null> {
  let unlisten: (() => void) | undefined;
  const scanId =
    options?.scanId ??
    (options?.signal || options?.onProgress
      ? `scan-${Math.random().toString(36).slice(2)}`
      : undefined);

  let abortHandler: (() => void) | undefined;
  if (options?.signal && scanId) {
    if (options.signal.aborted) {
      throw new DOMException('The operation was aborted', 'AbortError');
    }
    abortHandler = () => {
      void cancelScan(scanId);
    };
    options.signal.addEventListener('abort', abortHandler, { once: true });
  }

  try {
    if (options?.onProgress && isTauri) {
      try {
        unlisten = await listen<ScanProgress>('scan-progress', (event) => {
          if (!scanId || event.payload.scanId === scanId) {
            options.onProgress?.(event.payload);
          }
        });
      } catch (err) {
        console.warn('Tauri scan-progress listen failed:', err);
      }
    }

    return await invokeCommand('discover_library', { folderPath, scanId });
  } catch (err) {
    const fsErr = parseFsError(err);
    if (fsErr?.code === 'Cancelled') {
      throw new DOMException('The operation was aborted', 'AbortError');
    }
    console.error('Tauri discoverLibrary failed:', fsErr ?? err);
    return null;
  } finally {
    if (abortHandler && options?.signal) {
      options.signal.removeEventListener('abort', abortHandler);
    }
    unlisten?.();
  }
}

export async function naturalSortPaths(paths: string[]): Promise<string[]> {
  try {
    return await invokeCommand('natural_sort_paths', { paths });
  } catch (err) {
    console.warn('Tauri naturalSortPaths failed:', parseFsError(err) ?? err);
    return paths;
  }
}

export async function resolvePath(
  mangaId?: string,
  relativePath = '',
  localPath?: string,
): Promise<string> {
  return await invokeCommand('resolve_manga_path', { mangaId, relativePath, localPath });
}

export async function checkAccess(mangaId?: string, localPath?: string): Promise<boolean> {
  try {
    return await invokeCommand('check_access', { mangaId, localPath });
  } catch (err) {
    console.warn('Tauri checkAccess failed:', parseFsError(err) ?? err);
    return false;
  }
}

export async function checkLibraryAccess(mangaIds?: string[]): Promise<string[]> {
  try {
    return await invokeCommand('check_library_access', { mangaIds });
  } catch (err) {
    console.warn('Tauri checkLibraryAccess failed:', parseFsError(err) ?? err);
    return mangaIds ?? [];
  }
}

export async function cancelScan(scanId: string): Promise<boolean> {
  try {
    return await invokeCommand('cancel_scan', { scanId });
  } catch (err) {
    console.warn('Tauri cancelScan failed for', scanId, err);
    return false;
  }
}

function toArrayBuffer(response: unknown): ArrayBuffer | null {
  if (response instanceof ArrayBuffer) {
    return response;
  }
  if (response instanceof Uint8Array) {
    if (
      response.buffer instanceof ArrayBuffer &&
      response.byteOffset === 0 &&
      response.byteLength === response.buffer.byteLength
    ) {
      return response.buffer;
    }
    return response.buffer.slice(
      response.byteOffset,
      response.byteOffset + response.byteLength,
    ) as ArrayBuffer;
  }
  if (Array.isArray(response)) {
    return new Uint8Array(response).buffer;
  }
  return null;
}

export async function readFile(absolutePath: string): Promise<ArrayBuffer | null> {
  try {
    const response = await invokeCommand('read_file', {
      absolutePath,
    });
    return toArrayBuffer(response);
  } catch (err) {
    console.error('Tauri readFile failed for', absolutePath, parseFsError(err) ?? err);
    return null;
  }
}

export async function storageCheckAccess(
  mangaId?: string,
  localPath?: string,
  force?: boolean,
): Promise<boolean> {
  try {
    return await invokeCommand('storage_check_access', { mangaId, localPath, force });
  } catch (err) {
    console.warn('Tauri storageCheckAccess failed:', parseFsError(err) ?? err);
    return false;
  }
}

export async function storageReadMangaPage(
  mangaId?: string,
  relativePath = '',
  localPath?: string,
): Promise<ArrayBuffer | null> {
  try {
    const response = await invokeCommand('storage_read_manga_page', {
      mangaId,
      relativePath,
      localPath,
    });
    return toArrayBuffer(response);
  } catch (err) {
    console.error('Tauri storageReadMangaPage failed for', relativePath, parseFsError(err) ?? err);
    return null;
  }
}

export function convertFileSrc(filePath: string, protocol = 'mangaimg'): string {
  if (typeof tauriConvertFileSrc === 'function' && isTauri) {
    try {
      return tauriConvertFileSrc(filePath, protocol);
    } catch {
      // fallback below
    }
  }
  const normalized = filePath.replace(/\\/g, '/');
  const isWindowsDrive = /^([a-zA-Z]):/.test(normalized);
  const drivePrefix = isWindowsDrive ? normalized.slice(0, 1) + '%3A' : '';
  const rest = isWindowsDrive
    ? normalized.slice(2).replace(/^\/+/, '')
    : normalized.replace(/^\/+/, '');
  const segments = rest.split('/').filter(Boolean);
  const encoded = segments.map((s) => encodeURIComponent(s)).join('/');
  const cleanPath = drivePrefix ? drivePrefix + '/' + encoded : encoded;
  return `http://${protocol}.localhost/${cleanPath}`;
}
