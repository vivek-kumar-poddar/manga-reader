import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { assertAtMost, limits, withinTime } from '../limits';
import type { ScanOptions, Source } from '../importTypes';

export async function fromPdf(file: File, { signal, update }: ScanOptions): Promise<Source> {
  assertAtMost(file.size, 100 * 1024 * 1024, 'PDF size (bytes)');
  const title = file.name.replace(/\.pdf$/i, '').trim() || 'PDF comic';
  const data = await withinTime(file.arrayBuffer(), limits.ioTimeoutMs, 'Reading PDF', signal);
  signal?.throwIfAborted();
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({ data, enableXfa: false, useWasm: false });
  const cancelLoading = () => {
    void task.destroy().catch(() => {});
  };
  signal?.addEventListener('abort', cancelLoading, { once: true });
  const files: Source['files'] = new Map();
  let totalBytes = 0;
  try {
    const document = await withinTime(task.promise, limits.ioTimeoutMs, 'Opening PDF', signal);
    assertAtMost(document.numPages, 1000, 'PDF pages');
    if (!document.numPages) throw new Error('This PDF has no pages.');
    for (let index = 1; index <= document.numPages; index++) {
      signal?.throwIfAborted();
      const page = await withinTime(
        document.getPage(index),
        limits.imageTimeoutMs,
        'Opening PDF page',
        signal,
      );
      const natural = page.getViewport({ scale: 1 });
      if (![natural.width, natural.height].every((value) => value > 0 && Number.isFinite(value))) {
        throw new Error('Invalid PDF page dimensions.');
      }
      const viewport = page.getViewport({
        scale: Math.min(1600 / natural.width, 2200 / natural.height, 3),
      });
      const canvas = window.document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const render = page.render({ canvas, viewport });
      const cancelPage = () => render.cancel();
      signal?.addEventListener('abort', cancelPage, { once: true });
      try {
        await withinTime(render.promise, limits.imageTimeoutMs, 'Rendering PDF page', signal);
        const blob = await withinTime(
          new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')),
          limits.imageTimeoutMs,
          'Preparing PDF page',
          signal,
        );
        if (!blob) throw new Error(`Could not render PDF page ${index}.`);
        totalBytes += blob.size;
        assertAtMost(totalBytes, 512 * 1024 * 1024, 'Rendered PDF size (bytes)');
        const name = `${String(index).padStart(4, '0')}.png`;
        files.set(
          name,
          new File([blob], name, { type: blob.type, lastModified: file.lastModified }),
        );
        update?.({ phase: 'discover', done: index, total: document.numPages, title });
      } finally {
        signal?.removeEventListener('abort', cancelPage);
        render.cancel();
        page.cleanup();
        canvas.width = canvas.height = 0;
      }
    }
    return { title, files, issues: [], keepOffline: true };
  } finally {
    signal?.removeEventListener('abort', cancelLoading);
    await task.destroy().catch(() => {});
  }
}
