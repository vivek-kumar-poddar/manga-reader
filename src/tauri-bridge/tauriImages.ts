import { invoke } from '@tauri-apps/api/core';
import { invokeCommand } from './runtime';
import { parseFsError } from './errors';
import type { CachedImageResult } from './types';

export async function getImageDimensions(
  absolutePath: string,
): Promise<{ width: number; height: number } | null> {
  try {
    const dim = await invokeCommand('get_image_dimensions', {
      absolutePath,
    });
    if (dim && Array.isArray(dim) && dim.length === 2) {
      return { width: dim[0], height: dim[1] };
    }
    return null;
  } catch (err) {
    console.warn('Tauri getImageDimensions failed for', absolutePath, parseFsError(err) ?? err);
    return null;
  }
}

export async function saveThumbnail(
  id: string,
  buffer: ArrayBuffer | Uint8Array,
): Promise<boolean> {
  try {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    await invoke('save_thumbnail', bytes, {
      headers: {
        'x-id': encodeURIComponent(id),
      },
    });
    return true;
  } catch (err) {
    console.warn('Tauri saveThumbnail failed for', id, parseFsError(err) ?? err);
    return false;
  }
}

export async function getThumbnailUrl(id: string, size?: number): Promise<string | null> {
  try {
    return await invokeCommand('get_thumbnail_url', { id, size: size ?? null });
  } catch (err) {
    console.warn('Tauri getThumbnailUrl failed for', id, parseFsError(err) ?? err);
    return null;
  }
}

export async function generateImageVariant(
  filePath: string,
  maxWidth: number,
  maxHeight: number,
): Promise<CachedImageResult | null> {
  try {
    return await invokeCommand('generate_image_variant', {
      filePath,
      maxWidth,
      maxHeight,
    });
  } catch (err) {
    console.warn('Tauri generateImageVariant failed for', filePath, parseFsError(err) ?? err);
    return null;
  }
}

export async function getThumbnail(id: string): Promise<ArrayBuffer | null> {
  try {
    const response = await invokeCommand('read_thumbnail', { id });
    if (response instanceof ArrayBuffer) {
      return response.byteLength > 0 ? response : null;
    }
    if (response instanceof Uint8Array) {
      if (response.byteLength === 0) return null;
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
    return null;
  } catch (err) {
    console.warn('Tauri getThumbnail failed for', id, parseFsError(err) ?? err);
    return null;
  }
}

export async function deleteThumbnail(id: string): Promise<void> {
  try {
    await invokeCommand('delete_thumbnail', { id });
  } catch (err) {
    console.warn('Tauri deleteThumbnail failed for', id, parseFsError(err) ?? err);
  }
}

export async function clearThumbnails(): Promise<void> {
  try {
    await invokeCommand('clear_thumbnails');
  } catch (err) {
    console.warn('Tauri clearThumbnails failed:', parseFsError(err) ?? err);
  }
}
