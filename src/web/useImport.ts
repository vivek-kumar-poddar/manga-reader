import { useState, useRef, useCallback, useEffect } from 'react';
import {
  discardScan,
  indexSource,
  scheduleBackground,
  getManga,
  errorMessage,
  type Summary,
  type ScanOptions,
  type Issue,
} from '../data.web';
import {
  importStatus,
  type ImportCallbacks,
  type ImportCompletion,
  type ImportPlan,
} from '../importTypes';
import { type ImportedTitleSummaryDto } from '../tauriBridge';

import { useImportDiscovery } from '../useImportDiscovery';

const resolveTarget = (target: Pick<Summary, 'id'>) => getManga(target.id);

export function useImport({ onRefresh, onNotify }: ImportCallbacks) {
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
    progressInterval: 80,
  });
  const [activeImports, setActiveImports] = useState(0);
  const [reports, setReports] = useState<ImportCompletion[]>([]);
  const indexing = useRef(new Set<AbortController>());
  const slots = useRef(new Set<Promise<void>>());
  const indexingTargets = useRef(new Set<string>());
  const mountedRef = useRef<boolean>(true);

  const cancel = useCallback(() => {
    if (!controller.current && indexing.current.size) {
      let latest: AbortController | undefined;
      for (const job of indexing.current) latest = job;
      latest?.abort();
      return;
    }
    cancelDiscovery();
    setState({ status: 'idle' });
  }, [cancelDiscovery, controller]);

  // Clean up on component unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelDiscovery();
      for (const job of indexing.current) job.abort();
      indexing.current.clear();
    };
  }, [cancelDiscovery]);

  const runImport = useCallback(
    async (plans: ImportPlan[], showSuccess: () => boolean) => {
      const job = new AbortController();
      indexing.current.add(job);
      const signal = job.signal;
      setActiveImports(indexing.current.size);
      if (foreground.status === 'preview') stagedSources.current = [];
      else setReports((prev) => prev.slice(1));
      setState({ status: 'idle' });
      const options: ScanOptions = { signal };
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
            if (plan.source.keepOffline && supportsOfflineCopies()) {
              try {
                await saveOfflineCopy(
                  result.m,
                  async (page) => {
                    const source = plan.source.files.get(page.path);
                    if (!source) throw new Error('Imported PDF page is unavailable.');
                    return readSourceFile(source);
                  },
                  signal,
                );
              } catch (error) {
                signal.throwIfAborted();
                issues.push({
                  path: plan.source.title,
                  reason: `Offline copy could not be saved. ${errorMessage(error)}`,
                });
              }
            }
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
        if (mountedRef.current && (issues.length || showSuccess())) {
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
          setActiveImports(indexing.current.size);
        }
      }
    },
    [foreground.status, onNotify, onRefresh, setState, stagedSources],
  );

  const dismiss = useCallback(() => {
    if (foreground.status !== 'preview' && reports[0]) setReports((prev) => prev.slice(1));
    else {
      releasePreview();
      setState({ status: 'idle' });
    }
  }, [releasePreview, foreground.status, reports, setState]);

  return {
    ...importStatus(foreground, activeImports, reports[0]),
    discover,
    runImport,
    cancel,
    dismiss,
  };
}
import { saveOfflineCopy, supportsOfflineCopies } from '../offlineCopies';
import { readSourceFile } from './readSourceFile';
