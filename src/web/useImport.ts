import { useState, useRef, useCallback, useEffect } from 'react';
import {
  discardScan,
  indexSource,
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
import { type ImportedTitleSummaryDto } from '../tauriBridge';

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
  const [foreground, setState] = useState<ImportState>({ status: 'idle' });
  const [scans, setScans] = useState(new Map<AbortController, ScanState>());
  const [reports, setReports] = useState<Extract<ImportState, { status: 'complete' }>[]>([]);
  const indexing = useRef(new Set<AbortController>());
  const slots = useRef(new Set<Promise<void>>());
  const indexingTargets = useRef(new Set<string>());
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
  }, [cleanupStaged]);

  const beginController = useCallback(() => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    return next;
  }, []);

  const cancel = useCallback(() => {
    if (!controller.current && indexing.current.size) {
      let latest: AbortController | undefined;
      for (const job of indexing.current) latest = job;
      latest?.abort();
      return;
    }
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
      for (const job of indexing.current) job.abort();
      indexing.current.clear();
      finish();
    };
  }, [finish]);

  const discover = useCallback(
    async (read: (options: ScanOptions) => Promise<Source[]>, target?: Summary | Manga) => {
      const opId = ++activeOp.current;
      cleanupStaged();
      setState({
        status: 'discovering',
        scan: { phase: 'discover', done: 0, total: 0, title: target?.title ?? '' },
      });

      const signal = beginController().signal;
      let last = 0;
      const options: ScanOptions = {
        signal,
        update: (scan) => {
          const now = performance.now();
          if (activeOp.current === opId && (now - last > 80 || scan.done === scan.total)) {
            last = now;
            setState((prev) =>
              prev.status === 'discovering' ? { status: 'discovering', scan } : prev,
            );
          }
        },
      };
      let sources: Source[] = [];

      try {
        sources = await read(options);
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
          const targetManga = target ? await getManga(target.id) : undefined;
          if (activeOp.current !== opId || signal.aborted) {
            discardScan(sources);
            return;
          }
          setState({
            status: 'preview',
            preview: { sources, target: targetManga },
          });
        }
      } catch (e) {
        if (activeOp.current === opId) {
          cleanupStaged();
          const isAbort = e instanceof DOMException && e.name === 'AbortError';
          const msg = isAbort ? 'Import cancelled. Existing data is unchanged.' : errorMessage(e);
          setState(isAbort ? { status: 'idle' } : { status: 'failed', message: msg });
          onNotify(msg);
        } else if (sources.length > 0) {
          discardScan(sources);
        }
      } finally {
        if (activeOp.current === opId) {
          controller.current = null;
        }
      }
    },
    [beginController, cleanupStaged, onNotify],
  );

  const runImport = useCallback(
    async (plans: ImportPlan[]) => {
      const job = new AbortController();
      indexing.current.add(job);
      const signal = job.signal;
      let last = 0;
      setScans((prev) =>
        new Map(prev).set(job, {
          phase: 'index',
          done: 0,
          total: 0,
          title: plans[0]?.source.title ?? '',
        }),
      );
      if (foreground.status === 'preview') stagedSources.current = [];
      else setReports((prev) => prev.slice(1));
      setState({ status: 'idle' });
      const options: ScanOptions = {
        signal,
        update: (scan) => {
          const now = performance.now();
          if (indexing.current.has(job) && (now - last > 80 || scan.done === scan.total)) {
            last = now;
            setScans((prev) => new Map(prev).set(job, scan));
          }
        },
      };
      let releaseSlot: (() => void) | undefined;
      const slot = new Promise<void>((resolve) => {
        releaseSlot = resolve;
      });
      const issues: Issue[] = [];
      const retry: ImportPlan[] = [];
      const titles: ImportedTitleSummaryDto[] = [];
      let count = 0;
      let reused = 0;

      try {
        while (slots.current.size >= 2) {
          signal.throwIfAborted();
          await Promise.race(slots.current);
        }
        signal.throwIfAborted();
        slots.current.add(slot);
        for (const plan of plans) {
          signal.throwIfAborted();
          const target = plan.targetId;
          if (target && indexingTargets.current.has(target)) {
            issues.push({
              path: plan.source.title,
              reason: 'An import for this title is already running.',
            });
            retry.push(plan);
            continue;
          }
          if (target) indexingTargets.current.add(target);
          try {
            const previous = target ? await getManga(target) : undefined;
            const result = await indexSource(
              plan.source,
              options,
              previous,
              plan.sort,
              plan.targetId,
            );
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
            signal.throwIfAborted();
            const msg = errorMessage(e);
            issues.push({ path: plan.source.title, reason: msg });
            retry.push(plan);
          } finally {
            if (target) indexingTargets.current.delete(target);
          }
        }

        signal.throwIfAborted();
        if (mountedRef.current) {
          setReports((prev) => [
            ...prev,
            { status: 'complete', report: { titles, count, reused, issues, retry } },
          ]);
        }
      } catch (e) {
        if (mountedRef.current) {
          if (count > 0) await onRefresh().catch(() => {});
          const isAbort = e instanceof DOMException && e.name === 'AbortError';
          onNotify(
            isAbort
              ? `Import cancelled. ${count} completed titles saved; the unfinished title was not changed.`
              : errorMessage(e),
          );
        }
      } finally {
        discardScan(plans.map((p) => p.source));
        slots.current.delete(slot);
        releaseSlot?.();
        if (indexing.current.delete(job)) {
          setScans((prev) => {
            const next = new Map(prev);
            next.delete(job);
            return next;
          });
        }
      }
    },
    [foreground.status, onNotify, onRefresh],
  );

  const dismiss = useCallback(() => {
    if (foreground.status !== 'preview' && reports[0]) setReports((prev) => prev.slice(1));
    else {
      cleanupStaged();
      setState({ status: 'idle' });
    }
  }, [cleanupStaged, foreground.status, reports]);

  let scan: ScanState | undefined;
  for (const value of scans.values()) scan = value;
  const state: ImportState =
    foreground.status === 'discovering' || foreground.status === 'preview'
      ? foreground
      : scan
        ? { status: 'indexing', scan }
        : (reports[0] ?? foreground);
  return {
    state,
    isBusy: foreground.status === 'discovering' || scans.size > 0,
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
