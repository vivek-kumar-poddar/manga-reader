import { useState, useRef, useCallback, useEffect } from 'react';
import {
  warmSources,
  discardScan,
  indexSource,
  saveManga,
  scheduleBackground,
  getManga,
  errorMessage,
  type Source,
  type Summary,
  type Manga,
  type ScanState,
  type ScanOptions,
  type Issue,
} from '../data.web';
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
  const mountedRef = useRef<boolean>(true);

  const cleanupStaged = useCallback(() => {
    if (stagedSources.current.length > 0) {
      discardScan(stagedSources.current);
      stagedSources.current = [];
    }
  }, []);

  const finish = useCallback(() => {
    controller.current = null;
    cleanupStaged();
    desktopAPI.setProgressBar(-1);
  }, [cleanupStaged]);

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
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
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
      cleanupStaged();
      setState({
        status: 'discovering',
        scan: { phase: 'discover', done: 0, total: 0, title: target?.title ?? '' },
      });

      const options = startOptions(opId, 'discover');
      let sources: Source[] = [];
      let outcome: 'preview' | 'failed' | 'cancelled' | 'idle' = 'idle';

      try {
        sources = await read(options);
        if (activeOp.current !== opId) {
          discardScan(sources);
          return;
        }
        stagedSources.current = sources;
        await warmSources(sources, options);
        if (activeOp.current !== opId) {
          cleanupStaged();
          return;
        }
        options.signal?.throwIfAborted();

        if (!sources.length) {
          throw new Error(
            'No supported image candidates found. Select folders with images, or extract archives first.',
          );
        }

        if (activeOp.current === opId) {
          const targetManga = target ? await getManga(target.id) : undefined;
          outcome = 'preview';
          setState({
            status: 'preview',
            preview: { sources, target: targetManga },
          });
        }
      } catch (e) {
        if (activeOp.current === opId) {
          cleanupStaged();
          const isAbort = e instanceof DOMException && e.name === 'AbortError';
          outcome = isAbort ? 'cancelled' : 'failed';
          const msg = isAbort ? 'Import cancelled. Existing data is unchanged.' : errorMessage(e);
          setState(isAbort ? { status: 'idle' } : { status: 'failed', message: msg });
          onNotify(msg);
        } else if (sources.length > 0) {
          discardScan(sources);
        }
      } finally {
        if (activeOp.current === opId) {
          controller.current = null;
          if (outcome !== 'preview') {
            desktopAPI.setProgressBar(-1);
          }
        }
      }
    },
    [cleanupStaged, onNotify, startOptions],
  );

  const runImport = useCallback(
    async (plans: ImportPlan[]) => {
      const opId = ++activeOp.current;
      setState({
        status: 'indexing',
        scan: { phase: 'index', done: 0, total: 0, title: plans[0]?.source.title ?? '' },
      });

      const options = startOptions(opId, 'index');
      const issues: Issue[] = [];
      const retry: ImportPlan[] = [];
      const titles: ImportedTitleSummaryDto[] = [];
      let count = 0;
      let reused = 0;

      try {
        for (const plan of plans) {
          if (activeOp.current !== opId) break;
          options.signal?.throwIfAborted();
          try {
            const previous = plan.targetId ? await getManga(plan.targetId) : undefined;
            const result = await indexSource(
              plan.source,
              options,
              previous,
              plan.sort,
              plan.targetId,
            );
            if (activeOp.current !== opId || options.signal?.aborted) {
              break;
            }
            await saveManga(result.m);
            count++;
            titles.push({
              id: result.m.id,
              title: result.m.title,
              slug: result.m.slug || '',
              localPath: result.m.localPath || '',
              updatedAt: result.m.updatedAt,
              chapterCount: result.m.chapters.length,
              pageCount: result.m.chapters.reduce((n, c) => n + c.pages.length, 0),
              hasPendingDimensions: result.m.chapters.some((c) =>
                c.pages.some((p) => p.dimensionsPending),
              ),
              reused: result.reused,
            });
            scheduleBackground(result.m);
            reused += result.reused;
            issues.push(
              ...result.issues.map((i) => ({ ...i, path: plan.source.title + '/' + i.path })),
            );
            if (result.issues.length) {
              retry.push({ ...plan, targetId: result.m.id });
            }
          } catch (e) {
            if (activeOp.current !== opId || options.signal?.aborted) {
              break;
            }
            options.signal?.throwIfAborted();
            const msg = errorMessage(e);
            issues.push({ path: plan.source.title, reason: msg });
            retry.push(plan);
          }
        }

        if (mountedRef.current && (activeOp.current === opId || count > 0)) {
          await onRefresh();
        }
        if (activeOp.current === opId) {
          setState({
            status: 'complete',
            report: { titles, count, reused, issues, retry },
          });
        }
      } catch (e) {
        if (mountedRef.current && (activeOp.current === opId || count > 0)) {
          await onRefresh();
        }
        if (activeOp.current === opId) {
          const isAbort = e instanceof DOMException && e.name === 'AbortError';
          const msg = isAbort
            ? `Import cancelled. ${count} completed titles saved; the unfinished title was not changed.`
            : errorMessage(e);
          setState(isAbort ? { status: 'idle' } : { status: 'failed', message: msg });
          onNotify(msg);
        }
      } finally {
        discardScan(plans.map((p) => p.source));
        if (activeOp.current === opId) {
          finish();
        }
      }
    },
    [finish, onNotify, onRefresh, startOptions],
  );

  const dismiss = useCallback(() => {
    cleanupStaged();
    setState({ status: 'idle' });
  }, [cleanupStaged]);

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
