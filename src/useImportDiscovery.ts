import { useCallback, useRef, useState } from 'react';
import type { Manga, Summary } from './model';

import type { ImportForeground, ScanState, Source } from './importTypes';

type DiscoveryOptions = {
  signal: AbortSignal;
  update: (scan: ScanState) => void;
};

export function useImportDiscovery({
  discard,
  resolveTarget,
  errorMessage,
  onNotify,
  progressInterval,
  onFailure,
}: {
  discard: (sources: Source[]) => void;
  resolveTarget: (
    target: Pick<Summary, 'id' | 'title'>,
  ) => Manga | undefined | Promise<Manga | undefined>;
  errorMessage: (error: unknown) => string;
  onNotify: (message: string) => void;
  progressInterval?: number;
  onFailure?: (error: unknown, message: string, durationMs: number, title?: string) => void;
}) {
  const [foreground, setState] = useState<ImportForeground>({ status: 'idle' });
  const activeOp = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const stagedSources = useRef<Source[]>([]);

  const releasePreview = useCallback(() => {
    const sources = stagedSources.current;
    stagedSources.current = [];
    if (sources.length) discard(sources);
  }, [discard]);

  const cancelDiscovery = useCallback(() => {
    activeOp.current++;
    controller.current?.abort();
    controller.current = null;
    releasePreview();
  }, [releasePreview]);

  const discover = useCallback(
    async (read: (options: DiscoveryOptions) => Promise<Source[]>, target?: Summary | Manga) => {
      cancelDiscovery();
      const opId = activeOp.current;
      const operation = new AbortController();
      controller.current = operation;
      const { signal } = operation;
      setState({
        status: 'discovering',
        scan: { phase: 'discover', done: 0, total: 0, title: target?.title ?? '' },
      });
      const started = performance.now();
      let lastUpdate = 0;

      try {
        const sources = await read({
          signal,
          update: (scan) => {
            if (activeOp.current !== opId) return;
            if (progressInterval !== undefined) {
              const now = performance.now();
              if (now - lastUpdate <= progressInterval && scan.done !== scan.total) return;
              lastUpdate = now;
            }
            setState((prev) =>
              prev.status === 'discovering' ? { status: 'discovering', scan } : prev,
            );
          },
        });
        if (activeOp.current !== opId) {
          discard(sources);
          return;
        }
        stagedSources.current = sources;
        signal.throwIfAborted();
        if (!sources.length) {
          throw new Error(
            'No supported image candidates found. Select folders with images, or extract archives first.',
          );
        }

        const previewTarget = target ? await resolveTarget(target) : undefined;
        if (activeOp.current !== opId) return;
        signal.throwIfAborted();
        setState({ status: 'preview', preview: { sources, target: previewTarget } });
      } catch (error) {
        if (activeOp.current !== opId) return;
        releasePreview();
        const aborted = error instanceof DOMException && error.name === 'AbortError';
        const message = aborted
          ? 'Import cancelled. Existing data is unchanged.'
          : errorMessage(error);
        setState(aborted ? { status: 'idle' } : { status: 'failed', message });
        onNotify(message);
        if (!aborted) {
          onFailure?.(error, message, Math.round(performance.now() - started), target?.title);
        }
      } finally {
        if (activeOp.current === opId) controller.current = null;
      }
    },
    [
      cancelDiscovery,
      discard,
      errorMessage,
      onFailure,
      onNotify,
      progressInterval,
      releasePreview,
      resolveTarget,
    ],
  );

  return {
    foreground,
    setState,
    controller,
    stagedSources,
    releasePreview,
    cancelDiscovery,
    discover,
  };
}
