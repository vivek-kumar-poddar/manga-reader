import { buildIndexPlan, type IndexPlan, type PlanRequest, type PlanResponse } from './plan';

async function requestPlan(request: PlanRequest, signal?: AbortSignal): Promise<IndexPlan> {
  const worker = new Worker(new URL('./planWorker.ts', import.meta.url), { type: 'module' });
  let abort: (() => void) | undefined;
  try {
    return await new Promise<IndexPlan>((resolve, reject) => {
      abort = () => reject(signal?.reason ?? new DOMException('Import cancelled', 'AbortError'));
      signal?.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }: MessageEvent<PlanResponse>) => {
        if (data && typeof data === 'object' && 'plan' in data) resolve(data.plan);
        else reject(new Error(data?.error || 'Could not read the import plan.'));
      };
      worker.onerror = (event) => {
        event.preventDefault();
        reject(new Error(event.message || 'Could not load the import worker.'));
      };
      worker.onmessageerror = () => reject(new Error('Could not read the import plan.'));
      worker.postMessage(request);
      if (signal?.aborted) abort();
    });
  } finally {
    worker.terminate();
    if (abort) signal?.removeEventListener('abort', abort);
  }
}

export async function planInWorker(request: PlanRequest, signal?: AbortSignal): Promise<IndexPlan> {
  signal?.throwIfAborted();
  if (typeof Worker !== 'undefined') {
    try {
      return await requestPlan(request, signal);
    } catch {
      signal?.throwIfAborted();
    }
  }

  // The module can fail to load after Worker construction. Keep imports usable and yield to input.
  let sliceStart = performance.now();
  const plan = await buildIndexPlan(request, () => {
    signal?.throwIfAborted();
    if (performance.now() - sliceStart < 8) return;
    return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
      signal?.throwIfAborted();
      sliceStart = performance.now();
    });
  });
  signal?.throwIfAborted();
  return plan;
}
