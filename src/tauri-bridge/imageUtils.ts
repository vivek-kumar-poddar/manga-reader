import { limits, assertImageDimensions, canResizeImage, withinTime } from '../limits';
import { readImageHeader } from './imageHeaders';

export function imageFile(f: Pick<File, 'name' | 'type'>): boolean {
  return (
    f.type.startsWith('image/') ||
    /\.(jpe?g|png|webp|avif|gif|bmp|svg|ico|heic|heif|tiff?)$/i.test(f.name)
  );
}

async function withBrowserImage<T>(
  file: Blob,
  signal: AbortSignal | undefined,
  options: { timeoutMs: number; timeoutMessage: string; loadError: string; abortMessage: string },
  useImage: (image: HTMLImageElement) => T | Promise<T>,
): Promise<T> {
  signal?.throwIfAborted();
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        cleanup();
        if (error) reject(error);
        else resolve();
      };
      const abort = () => finish(new DOMException(options.abortMessage, 'AbortError'));
      const timer = setTimeout(() => finish(new Error(options.timeoutMessage)), options.timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        image.onload = null;
        image.onerror = null;
      };
      signal?.addEventListener('abort', abort, { once: true });
      image.onload = () => finish();
      image.onerror = () => finish(new Error(options.loadError));
      try {
        image.src = url;
      } catch (error) {
        cleanup();
        reject(error);
      }
      if (signal?.aborted) abort();
    });
    return await useImage(image);
  } finally {
    image.src = '';
    URL.revokeObjectURL(url);
  }
}

export async function dimensions(
  file: File,
  signal?: AbortSignal,
): Promise<{ width: number; height: number }> {
  signal?.throwIfAborted();
  const prefixBytes = 4096;
  const header = await withinTime(
    readImageHeader(file, prefixBytes).then((size) =>
      size || file.size <= prefixBytes ? size : readImageHeader(file),
    ),
    limits.ioTimeoutMs,
    'Reading image header',
    signal,
  );
  if (header && header[0] > 0 && header[1] > 0) {
    const [width, height] = header;
    assertImageDimensions(width, height);
    return { width, height };
  }

  if (file.size > 100 * 1024 * 1024) throw new Error('Image exceeds the dimension probe limit.');

  // Folder refresh can run in a worker, where HTMLImageElement is unavailable.
  if (typeof Image === 'undefined') {
    return withinTime(
      createImageBitmap(file).then((bitmap) => {
        try {
          assertImageDimensions(bitmap.width, bitmap.height);
          return { width: bitmap.width, height: bitmap.height };
        } finally {
          bitmap.close();
        }
      }),
      limits.imageTimeoutMs,
      'Reading image dimensions',
      signal,
    );
  }

  return withBrowserImage(
    file,
    signal,
    {
      timeoutMs: limits.imageTimeoutMs,
      timeoutMessage: 'Image took too long to read. Retry this file.',
      loadError: 'Corrupt image or a format this browser cannot display.',
      abortMessage: 'Import cancelled',
    },
    (image) => {
      assertImageDimensions(image.naturalWidth, image.naturalHeight);
      return { width: image.naturalWidth, height: image.naturalHeight };
    },
  );
}

export async function thumbnail(
  file: File,
  signal?: AbortSignal,
  quality = 0.65,
): Promise<Blob | undefined> {
  signal?.throwIfAborted();
  const size = await readImageHeader(file);
  signal?.throwIfAborted();
  if (!size || !canResizeImage(...size)) return undefined;

  return withBrowserImage(
    file,
    signal,
    {
      timeoutMs: limits.coverTimeoutMs,
      timeoutMessage: 'Cover timed out',
      loadError: 'Cover unavailable',
      abortMessage: 'Cover decode aborted',
    },
    async (image) => {
      if (!canResizeImage(image.naturalWidth, image.naturalHeight)) return undefined;
      const canvas = document.createElement('canvas');
      try {
        const scale = Math.min(1024 / image.naturalWidth, 1024 / image.naturalHeight, 1.0);
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) return undefined;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return await withinTime(
          new Promise<Blob | undefined>((resolve) =>
            canvas.toBlob((blob) => resolve(blob ?? undefined), 'image/webp', quality),
          ),
          limits.coverTimeoutMs,
          'Encoding cover',
        );
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    },
  );
}

export async function downscaleImage(
  blob: Blob,
  targetWidth: number,
  targetHeight: number,
  signal?: AbortSignal,
): Promise<Blob> {
  signal?.throwIfAborted();

  if (typeof window === 'undefined' || !('createImageBitmap' in window)) {
    return blob;
  }

  let expired = false;
  const isConstrained =
    typeof navigator !== 'undefined' &&
    (Boolean(navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
      Boolean(
        (navigator as unknown as { deviceMemory?: number }).deviceMemory &&
        (navigator as unknown as { deviceMemory?: number }).deviceMemory! <= 4,
      ));
  const resizeQuality: ResizeQuality = isConstrained ? 'low' : 'medium';

  const task = createImageBitmap(blob, {
    resizeWidth: targetWidth,
    resizeHeight: targetHeight,
    resizeQuality,
  });

  void task.then(
    (bitmap) => {
      if (expired || signal?.aborted) {
        bitmap.close();
      }
    },
    () => {},
  );

  const onAbort = () => {
    expired = true;
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  let bitmap: ImageBitmap;
  try {
    bitmap = await withinTime(task, limits.imageTimeoutMs, 'Resizing image', signal);
  } catch (error) {
    expired = true;
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  if (signal?.aborted) {
    bitmap.close();
    throw new DOMException('Image resize aborted', 'AbortError');
  }

  const canvas = document.createElement('canvas');
  try {
    try {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('Image resizing canvas context is unavailable.');
      }
      context.drawImage(bitmap, 0, 0);
    } finally {
      bitmap.close();
    }

    return await withinTime(
      new Promise<Blob>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Image encoding aborted', 'AbortError'));
          return;
        }
        canvas.toBlob(
          (result) => {
            if (signal?.aborted) {
              reject(new DOMException('Image encoding aborted', 'AbortError'));
            } else {
              resolve(result || blob);
            }
          },
          'image/webp',
          0.8,
        );
      }),
      limits.imageTimeoutMs,
      'Encoding image',
      signal,
    );
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
