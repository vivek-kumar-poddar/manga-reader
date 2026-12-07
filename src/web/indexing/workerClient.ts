import { buildIndexPlan, type IndexPlan, type PlanRequest } from './plan';

export async function planInWorker(request: PlanRequest, signal?: AbortSignal): Promise<IndexPlan> {
  signal?.throwIfAborted();
  if (typeof Worker === 'undefined') return buildIndexPlan(request);

  let worker: Worker;
  try {
    worker = new Worker(new URL('./planWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    return buildIndexPlan(request);
  }

  let abort: (() => void) | undefined;
  try {
    return await new Promise<IndexPlan>((resolve, reject) => {
      abort = () => reject(signal?.reason ?? new DOMException('Import cancelled', 'AbortError'));
      signal?.addEventListener('abort', abort, { once: true });
      worker.onmessage = (event: MessageEvent<IndexPlan>) => resolve(event.data);
      worker.onerror = () => reject(new Error('Could not prepare the import in the worker.'));
      worker.onmessageerror = () => reject(new Error('Could not read the import plan.'));
      worker.postMessage(request);
      if (signal?.aborted) abort();
    });
  } finally {
    worker.terminate();
    if (abort) signal?.removeEventListener('abort', abort);
  }
}
