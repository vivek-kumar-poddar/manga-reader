import { Resource } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useState, useRef, useCallback, useEffect } from 'react';
import {
  broadcastSync,
  clearDirHandleCache,
  discardScan,
  errorMessage,
  type Source,
  type Summary,
  type Manga,
} from '../data';
import { importStatus, type ImportCompletion, type ImportPlan } from '../importTypes';
import { desktopAPI } from '../tauriBridge';

import { useImportDiscovery } from '../useImportDiscovery';

const resolveTarget = (target: Pick<Summary, 'id' | 'title'>) =>
  ({ id: target.id, title: target.title }) as Manga;

function recordDiscoveryFailure(
  error: unknown,
  message: string,
  durationMs: number,
  title?: string,
) {
  void desktopAPI.recordDiagnostic?.({
    operation: 'import',
    level: 'warn',
    code: (error as { name?: string })?.name,
    message,
    safeIdentifier: title,
    durationMs,
    retryable: true,
  });
}

type DesktopImportCompletion = ImportCompletion & {
  sources: Source[];
  report: { issueCount?: number; reportRid?: number };
};

export function useImport({
  onRefresh,
  onNotify,
}: {
  onRefresh: () => Promise<void>;
  onNotify: (message: string) => void;
}) {
  const {
    foreground,
    setState,
    controller,
    stagedSources,
    releasePreview,
    cancelDiscovery,
    discover,
  } = useImportDiscovery({
    discard: discardScan,
    resolveTarget,
    errorMessage,
    onNotify,
    onFailure: recordDiscoveryFailure,
  });
  const [activeImports, setActiveImports] = useState(0);
  const [reports, setReports] = useState<DesktopImportCompletion[]>([]);
  const indexing = useRef(new Map<number, AbortController>());
  const nextIndex = useRef(0);
  const reportResources = useRef(new Map<number, Resource>());
  useEffect(() => {
    let live = true;
    const listener = listen<string>('manga-import-saved', ({ payload: id }) => {
      if (live) broadcastSync({ type: 'library', id });
    });
    void listener.catch(() => {});
    return () => {
      live = false;
      void listener.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);
  const releaseReport = useCallback((rid?: number) => {
    if (rid === undefined) return;
    const resource = reportResources.current.get(rid);
    reportResources.current.delete(rid);
    void resource?.close().catch(() => {});
  }, []);

  const cancel = useCallback(() => {
    if (foreground.status !== 'discovering' && !controller.current && indexing.current.size) {
      let latest: AbortController | undefined;
      for (const active of indexing.current.values()) latest = active;
      latest?.abort();
      return;
    }
    cancelDiscovery();
    setState({ status: 'idle' });
  }, [cancelDiscovery, controller, foreground.status]);

  // Clean up on component unmount
  useEffect(() => {
    return () => {
      cancelDiscovery();
      for (const active of indexing.current.values()) active.abort();
      indexing.current.clear();
      for (const rid of reportResources.current.keys()) releaseReport(rid);
    };
  }, [cancelDiscovery, releaseReport]);

  const runImport = useCallback(
    async (plans: ImportPlan[], showSuccess: () => boolean) => {
      const job = ++nextIndex.current;
      const abortController = new AbortController();
      indexing.current.set(job, abortController);
      setActiveImports(indexing.current.size);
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
            addSeparately: plan.addSeparately,
            sort: plan.sort,
            preIssues: plan.source.issues,
          };
        });

        const report = await desktopAPI.runDesktopImport(nativePlans, {
          signal: abortController.signal,
          compactReport: true,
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
        if (
          !keepDiscoveryForRetry &&
          !(report.issueCount ?? report.issues.length) &&
          !showSuccess()
        ) {
          return;
        }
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
          setActiveImports(indexing.current.size);
        }
      }
    },
    [foreground.status, onNotify, onRefresh, releaseReport, reports, setState, stagedSources],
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
  }, [foreground.status, releasePreview, releaseReport, reports, setState]);

  return {
    ...importStatus(foreground, activeImports, reports[0]),
    discover,
    runImport,
    cancel,
    dismiss,
  };
}
