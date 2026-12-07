import { Resource } from '@tauri-apps/api/core';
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
      sources: Source[];
      report: {
        titles: ImportedTitleSummaryDto[];
        count: number;
        reused: number;
        issues: Issue[];
        issueCount?: number;
        reportRid?: number;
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
  const [indexScans, setIndexScans] = useState(new Map<number, ScanState>());
  const [reports, setReports] = useState<Extract<ImportState, { status: 'complete' }>[]>([]);
  const indexing = useRef(new Map<number, AbortController>());
  const nextIndex = useRef(0);
  const activeOp = useRef<number>(0);
  const controller = useRef<AbortController | null>(null);
  const stagedSources = useRef<Source[]>([]);
  const reportResources = useRef(new Map<number, Resource>());
  const releaseReport = useCallback((rid?: number) => {
    if (rid === undefined) return;
    const resource = reportResources.current.get(rid);
    reportResources.current.delete(rid);
    void resource?.close().catch(() => {});
  }, []);

  const releasePreview = useCallback(() => {
    discardScan(stagedSources.current);
    stagedSources.current = [];
  }, []);

  const finish = useCallback(() => {
    controller.current = null;
    releasePreview();
  }, [releasePreview]);

  const beginController = useCallback(() => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    return next;
  }, []);

  const cancel = useCallback(() => {
    if (foreground.status !== 'discovering' && !controller.current && indexing.current.size) {
      let latest: AbortController | undefined;
      for (const active of indexing.current.values()) latest = active;
      latest?.abort();
      return;
    }
    activeOp.current++;
    if (controller.current) {
      controller.current.abort();
    }
    finish();
    setState({ status: 'idle' });
  }, [finish, foreground.status]);

  // Clean up on component unmount
  useEffect(() => {
    return () => {
      activeOp.current++;
      controller.current?.abort();
      for (const active of indexing.current.values()) active.abort();
      indexing.current.clear();
      for (const rid of reportResources.current.keys()) releaseReport(rid);
      finish();
    };
  }, [finish, releaseReport]);

  const discover = useCallback(
    async (read: (options: ScanOptions) => Promise<Source[]>, target?: Summary | Manga) => {
      const opId = ++activeOp.current;
      releasePreview();
      setState({
        status: 'discovering',
        scan: { phase: 'discover', done: 0, total: 0, title: target?.title ?? '' },
      });

      const options: ScanOptions = {
        signal: beginController().signal,
        update: (scan) => {
          if (activeOp.current === opId) {
            setState((prev) =>
              prev.status === 'discovering' ? { status: 'discovering', scan } : prev,
            );
          }
        },
      };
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
          }
        }
      }
    },
    [beginController, onNotify, releasePreview],
  );

  const runImport = useCallback(
    async (plans: ImportPlan[]) => {
      const job = ++nextIndex.current;
      const abortController = new AbortController();
      indexing.current.set(job, abortController);
      const initialScan: ScanState = {
        phase: 'index',
        done: 0,
        total: 0,
        title: plans[0]?.source.title ?? '',
      };
      setIndexScans((prev) => new Map(prev).set(job, initialScan));
      const sources =
        foreground.status === 'preview' ? stagedSources.current : (reports[0]?.sources ?? []);
      let keepDiscoveryForRetry = false;
      if (foreground.status === 'preview') {
        // The native command owns the discovery snapshot through the commit.
        stagedSources.current = [];
        setState({ status: 'idle' });
      } else {
        releaseReport(reports[0]?.report.reportRid);
        setReports((prev) => prev.slice(1));
        setState({ status: 'idle' });
      }
      const startTime = performance.now();
      let reportRid: number | undefined;
      let published = false;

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
          compactReport: true,
          onProgress: (prog) => {
            if (!indexing.current.has(job)) return;
            setIndexScans((prev) =>
              new Map(prev).set(job, {
                phase: prog.phase as ScanState['phase'],
                done: prog.done,
                total: prog.total,
                title: prog.title,
              }),
            );
          },
        });

        reportRid = report.reportRid;
        if (reportRid !== undefined)
          reportResources.current.set(reportRid, new Resource(reportRid));
        clearDirHandleCache();
        for (const title of report.titles) broadcastSync({ type: 'library', id: title.id });

        if (!indexing.current.has(job)) return;

        if (report.cancelled) {
          const msg = `Import cancelled. ${report.count} completed titles saved; the unfinished title was not changed.`;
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

        keepDiscoveryForRetry = retry.length > 0;
        published = true;
        setReports((prev) => [
          ...prev,
          {
            status: 'complete',
            sources: keepDiscoveryForRetry ? sources : [],
            report: {
              titles: report.titles,
              count: report.count,
              reused: report.reused,
              issues: report.issues,
              issueCount: report.issueCount,
              reportRid,
              retry,
            },
          },
        ]);
      } catch (e) {
        await onRefresh().catch(() => {});
        if (indexing.current.has(job)) {
          const isAbort = e instanceof DOMException && e.name === 'AbortError';
          const msg = isAbort
            ? 'Import cancelled. Completed titles saved; the unfinished title was not changed.'
            : errorMessage(e);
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
        if (!published) releaseReport(reportRid);
        if (!keepDiscoveryForRetry) discardScan(sources);
        if (indexing.current.delete(job)) {
          setIndexScans((prev) => {
            const next = new Map(prev);
            next.delete(job);
            return next;
          });
        }
      }
    },
    [foreground.status, onNotify, onRefresh, releaseReport, reports],
  );

  const dismiss = useCallback(() => {
    if (foreground.status !== 'preview' && reports[0]) {
      releaseReport(reports[0].report.reportRid);
      discardScan(reports[0].sources);
      setReports((prev) => prev.slice(1));
    } else {
      releasePreview();
      setState({ status: 'idle' });
    }
  }, [foreground.status, releasePreview, releaseReport, reports]);

  let indexScan: ScanState | undefined;
  for (const scan of indexScans.values()) indexScan = scan;
  const state: ImportState =
    foreground.status === 'discovering' || foreground.status === 'preview'
      ? foreground
      : indexScan
        ? { status: 'indexing', scan: indexScan }
        : (reports[0] ?? foreground);

  return {
    state,
    isBusy: foreground.status === 'discovering' || indexScans.size > 0,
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
