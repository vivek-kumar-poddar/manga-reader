import { useState, useRef, useCallback, useEffect } from 'react';
import {
  broadcastSync,
  clearDirHandleCache,
  discardScan,
  errorMessage,
  type Source,
  type Summary,
  type Manga,
  type ScanState,
  type ScanOptions,
  type Issue,
} from '../data';
import { type ImportPlan } from '../ImportDialogs';
import { desktopAPI, type ImportedTitleSummaryDto } from '../tauriBridge';

type ImportState =
  | { status: 'idle' }
  | { status: 'discovering'; scan: ScanState }
  | { status: 'preview'; preview: { sources: Source[]; target?: Manga } }
  | { status: 'indexing'; scan: ScanState }
  | {
      status: 'complete';
      report: {
        titles: ImportedTitleSummaryDto[];
        count: number;
        reused: number;
        issues: Issue[];
        retry: ImportPlan[];
      };
    }
  | { status: 'failed'; message: string };

export function useImport({
  onRefresh,
  onNotify,
}: {
  onRefresh: () => Promise<void>;
  onNotify: (message: string) => void;
}) {
  const [state, setState] = useState<ImportState>({ status: 'idle' });
  const activeOp = useRef<number>(0);
  const controller = useRef<AbortController | null>(null);
  const stagedSources = useRef<Source[]>([]);

  const releasePreview = useCallback(() => {
    discardScan(stagedSources.current);
    stagedSources.current = [];
  }, []);

  const finish = useCallback(() => {
    controller.current = null;
    releasePreview();
    desktopAPI.setProgressBar(-1);
  }, [releasePreview]);

  const beginController = useCallback(() => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    return next;
  }, []);

  const cancel = useCallback(() => {
    activeOp.current++;
    if (controller.current) {
      controller.current.abort();
    }
    finish();
    setState({ status: 'idle' });
  }, [finish]);

  // Clean up on component unmount
  useEffect(() => {
    return () => {
      activeOp.current++;
      controller.current?.abort();
      finish();
    };
  }, [finish]);

  const startOptions = useCallback(
    (opId: number, phase: 'discover' | 'index'): ScanOptions => {
      const next = beginController();
      let last = 0;
      desktopAPI.setProgressBar(2);

      return {
        signal: next.signal,
        update: (s: ScanState) => {
          if (activeOp.current !== opId) return;
          const now = performance.now();
          if (now - last > 80 || s.done === s.total) {
            last = now;
            setState((prev) => {
              if (phase === 'discover' && prev.status === 'discovering') {
                return { status: 'discovering', scan: s };
              }
              if (phase === 'index' && prev.status === 'indexing') {
                return { status: 'indexing', scan: s };
              }
              return prev;
            });
            if (s.total > 0) {
              desktopAPI.setProgressBar(Math.min(1, Math.max(0, s.done / s.total)));
            } else {
              desktopAPI.setProgressBar(2);
            }
          }
        },
      };
    },
    [beginController],
  );

  const discover = useCallback(
    async (read: (options: ScanOptions) => Promise<Source[]>, target?: Summary | Manga) => {
      const opId = ++activeOp.current;
      releasePreview();
      setState({
        status: 'discovering',
        scan: { phase: 'discover', done: 0, total: 0, title: target?.title ?? '' },
      });

      const options = startOptions(opId, 'discover');
      const startTime = performance.now();
      let outcome: 'preview' | 'failed' | 'cancelled' | 'idle' = 'idle';

      try {
        const sources = await read(options);
        if (activeOp.current !== opId) {
          discardScan(sources);
          return;
        }
        stagedSources.current = sources;
        options.signal?.throwIfAborted();

        if (!sources.length) {
          throw new Error(
            'No supported image candidates found. Select folders with images, or extract archives first.',
          );
        }

        if (activeOp.current === opId) {
          const targetManga = target
            ? ({ id: target.id, title: target.title } as Manga)
            : undefined;
          outcome = 'preview';
          setState({
            status: 'preview',
            preview: { sources, target: targetManga },
          });
        }
      } catch (e) {
        if (activeOp.current === opId) {
          const isAbort = e instanceof DOMException && e.name === 'AbortError';
          outcome = isAbort ? 'cancelled' : 'failed';
          const msg = isAbort ? 'Import cancelled. Existing data is unchanged.' : errorMessage(e);
          setState(isAbort ? { status: 'idle' } : { status: 'failed', message: msg });
          onNotify(msg);
          if (!isAbort) {
            void desktopAPI.recordDiagnostic?.({
              operation: 'import',
              level: 'warn',
              code: (e as { name?: string })?.name,
              message: msg,
              safeIdentifier: target?.title,
              durationMs: Math.round(performance.now() - startTime),
              retryable: true,
            });
          }
        }
      } finally {
        if (activeOp.current === opId) {
          controller.current = null;
          if (outcome !== 'preview') {
            releasePreview();
            desktopAPI.setProgressBar(-1);
          }
        }
      }
    },
    [onNotify, releasePreview, startOptions],
  );

  const runImport = useCallback(
    async (plans: ImportPlan[]) => {
      const opId = ++activeOp.current;
      setState({
        status: 'indexing',
        scan: { phase: 'index', done: 0, total: 0, title: plans[0]?.source.title ?? '' },
      });

      const abortController = beginController();
      const startTime = performance.now();

      try {
        if (!desktopAPI.runDesktopImport) {
          throw new Error('Desktop batch import API is unavailable.');
        }

        const nativePlans = plans.map((plan) => {
          if (!plan.source.localPath) {
            throw new Error(`Folder path is missing for "${plan.source.title}".`);
          }
          return {
            localPath: plan.source.localPath,
            title: plan.source.title?.trim() || undefined,
            targetId: plan.targetId,
            sort: plan.sort,
            preIssues: plan.source.issues,
          };
        });

        const report = await desktopAPI.runDesktopImport(nativePlans, {
          signal: abortController.signal,
          onProgress: (prog) => {
            if (activeOp.current !== opId) return;
            setState((prev) =>
              prev.status === 'indexing'
                ? {
                    status: 'indexing',
                    scan: {
                      phase: prog.phase as 'discover' | 'index',
                      done: prog.done,
                      total: prog.total,
                      title: prog.title,
                    },
                  }
                : prev,
            );
          },
        });

        clearDirHandleCache();
        broadcastSync({ type: 'library' });
        await onRefresh();

        if (activeOp.current !== opId) return;

        if (report.cancelled) {
          const msg = `Import cancelled. ${report.count} completed titles saved; the unfinished title was not changed.`;
          setState({ status: 'idle' });
          onNotify(msg);
          return;
        }

        const retry = report.retryPlans.reduce<ImportPlan[]>((acc, item) => {
          const orig = plans[item.planIndex];
          if (orig) {
            acc.push({
              ...orig,
              targetId: item.targetId ?? orig.targetId,
            });
          }
          return acc;
        }, []);

        setState({
          status: 'complete',
          report: {
            titles: report.titles,
            count: report.count,
            reused: report.reused,
            issues: report.issues,
            retry,
          },
        });
      } catch (e) {
        await onRefresh();
        if (activeOp.current === opId) {
          const isAbort = e instanceof DOMException && e.name === 'AbortError';
          const msg = isAbort
            ? 'Import cancelled. Completed titles saved; the unfinished title was not changed.'
            : errorMessage(e);
          setState(isAbort ? { status: 'idle' } : { status: 'failed', message: msg });
          onNotify(msg);
          if (!isAbort) {
            void desktopAPI.recordDiagnostic?.({
              operation: 'import',
              level: 'error',
              code: (e as { name?: string })?.name,
              message: msg,
              durationMs: Math.round(performance.now() - startTime),
              retryable: true,
            });
          }
        }
      } finally {
        if (activeOp.current === opId) {
          finish();
        }
      }
    },
    [beginController, finish, onNotify, onRefresh],
  );

  const dismiss = useCallback(() => {
    releasePreview();
    setState({ status: 'idle' });
  }, [releasePreview]);

  return {
    state,
    isBusy: state.status === 'discovering' || state.status === 'indexing',
    scanState:
      state.status === 'discovering' || state.status === 'indexing'
        ? state.scan
        : { phase: 'discover' as const, done: 0, total: 0, title: '' },
    discover,
    runImport,
    cancel,
    dismiss,
  };
}
