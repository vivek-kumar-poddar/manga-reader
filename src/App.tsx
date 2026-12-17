import { subscribeStorageSync, isLocalProgressSave, onMangaDelete } from './sync';
import { usePersonalTracker } from './personalTracker';
import { downloadBlob } from './downloadBlob';
import { useState, useEffect, useMemo, useRef, useCallback, lazy, Suspense } from 'react';
import { Route, Routes, matchPath, useLocation, useNavigate } from 'react-router-dom';
import { LoaderCircle, X } from 'lucide-react';
import BookmarksPage from './Bookmarks';
import { useImport } from '@platform/useImport';
import { ImportDialog } from './ImportDialogs';
import type { ImportPlan } from './importTypes';
import ImportComplete, { type ImportPreviewTitle } from './ImportComplete';
import { applyUpdate, hasUpdate, savePendingReaderProgress } from './updates';
import { desktopAPI } from './tauriBridge';
import {
  resumeBackground,
  refreshFolder,
  listLibrary,
  getStoredSettings,
  saveStoredSettings,
  ensureLibraryMigrated,
  defaults,
  parseSettings,
  fromHandle,
  fromFiles,
  fromDesktopFolder,
  droppedSources,
  errorMessage,
  access,
  setAccessCacheEntry,
  clearDirHandleCache,
  sessionFiles,
  broadcastSync,
  chapterPreviews,
  type Manga,
  type Summary,
  type Settings,
  type Directory,
  type ScanState,
} from './data';
import { AppContext } from './app-tsx/AppContext';
import { Library } from './app-tsx/Library';
import { DesktopTitleBar } from './app-tsx/DesktopTitleBar';
import { libraryPath, settingsPath, statsPath } from './paths';
import { clearMangaReaderPreferences } from './reader-tsx/mangaReaderPreferences';
import { clearTitleOrganization } from './app-tsx/titleOrganization';
import { useWatchedFolders } from './app-tsx/watchedFolders';
import { clearTitleEdits, readTitleEdits } from './titleEdits';
import { clearTitleProfile, useProfileRevision } from './profilePreferences';
import { correctionsPrefix } from './reader-tsx/pageCorrections';
import { removeQueuedTitle } from './readingQueue';
import type { OpdsBook, OpdsConnection } from './opds/catalog';
import { downloadOpdsBook } from './opds/client';
import { ServerLibrary, ServerLibraryContext, useServerSession } from './opds/ServerLibrary';
import { useServerLibraryEnabled } from './opds/preferences';

const Reader = lazy(() => import('./Reader'));
const MangaDetails = lazy(() => import('./MangaDetails'));
const SettingsPage = lazy(() => import('./settingspanel-tsx'));
const YourStatsPage = lazy(() => import('./app-tsx/YourStatsPage'));

export default function App() {
  usePersonalTracker();
  useEffect(
    () =>
      onMangaDelete((id) => {
        clearMangaReaderPreferences(id);
        clearTitleOrganization(id);
        clearTitleEdits(id);
        clearTitleProfile(correctionsPrefix, id);
        removeQueuedTitle(id);
      }),
    [],
  );
  const { pathname, key: locationKey } = useLocation();
  const navigate = useNavigate();
  const onSettingsPage = Boolean(matchPath(settingsPath, pathname));
  const readerOpen =
    !onSettingsPage &&
    !matchPath(statsPath, pathname) &&
    (matchPath('/read/:mangaId', pathname) || matchPath('/:slug/:chapterSegment', pathname));
  const activeLocation = useRef(locationKey);
  const openingSettings = useRef<string | null>(null);
  activeLocation.current = locationKey;
  const [settings, setSettingsState] = useState<Settings>(defaults);
  const [storedLibrary, setLibrary] = useState<Summary[]>([]);
  const profileRevision = useProfileRevision();
  const library = useMemo(
    () =>
      storedLibrary.map((manga) => {
        const title = readTitleEdits(manga.id).title;
        return title ? { ...manga, title } : manga;
      }),
    [storedLibrary, profileRevision],
  );
  const [ready, setReady] = useState(false);
  const [serverLibraryOpen, setServerLibraryOpen] = useState(false);
  const serverLibraryEnabled = useServerLibraryEnabled();
  const serverDownload = useRef<AbortController | undefined>(undefined);
  const [importReceipt, setImportReceipt] = useState<{
    titles: ImportPreviewTitle[];
    dismiss: () => void;
  }>();
  const [notice, notify] = useState('');
  const [updateReady, setUpdateReady] = useState(hasUpdate());
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const pending = useRef<Summary | Manga | undefined>(undefined);
  const standardOnly = useRef(false);
  const [pendingDesktopDrops, setPendingDesktopDrops] = useState<string[][]>([]);
  const startupCheck = useRef<Promise<void> | undefined>(undefined);
  const refreshingFolders = useRef(new Set<string>());
  const refreshGeneration = useRef(0);
  const refresh = useCallback(async () => {
    const generation = ++refreshGeneration.current;
    const next = await listLibrary();
    if (generation === refreshGeneration.current) setLibrary(next);
  }, []);

  const {
    state: importState,
    isBusy: busy,
    discover,
    runImport,
    cancel,
    dismiss: dismissImport,
  } = useImport({
    onRefresh: refresh,
    onNotify: notify,
  });
  const watchedFolders = useWatchedFolders(ready ? library : [], ready && !busy);

  function confirmImport(plans: ImportPlan[]) {
    let acknowledged = false;
    const clearReceipt = () => {
      setImportReceipt((current) => (current === receipt ? undefined : current));
    };
    const receipt = {
      titles: plans.map((plan) => {
        const chapters = plan.chapters ?? chapterPreviews(plan.source);
        return {
          title: plan.source.title.trim(),
          chapterCount: chapters.length,
          pageCount: chapters.reduce((count, chapter) => count + chapter.pageCount, 0),
          previewCover: plan.previewCover,
        };
      }),
      dismiss: () => {
        acknowledged = true;
        clearReceipt();
      },
    };
    setImportReceipt(receipt);
    void runImport(plans, () => !acknowledged).finally(clearReceipt);
  }

  useEffect(() => {
    const blocked = () =>
      notify(
        'Close other Reader tabs to finish upgrading local storage. Your data will be preserved.',
      );
    window.addEventListener('reader-storage-blocked', blocked);
    let scheduled = false;

    const unsubscribe = subscribeStorageSync((data) => {
      if (scheduled || isLocalProgressSave(data)) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        void refresh().catch((error) => notify(errorMessage(error)));
      });
    });

    const init = async () => {
      try {
        if (desktopAPI.isDesktop) {
          await ensureLibraryMigrated();
        }
        await Promise.all([
          refresh(),
          getStoredSettings().then((s) => {
            if (s) {
              setSettingsState(s);
            }
          }),
        ]);
        startupCheck.current ??= resumeBackground().catch(() => {});
      } catch (e) {
        notify(errorMessage(e));
      } finally {
        setReady(true);
      }
    };
    void init();

    return () => {
      window.removeEventListener('reader-storage-blocked', blocked);
      unsubscribe();
    };
  }, [refresh]);

  useEffect(() => {
    const update = () => setUpdateReady(hasUpdate());
    window.addEventListener('reader-update-ready', update);
    update();
    return () => window.removeEventListener('reader-update-ready', update);
  }, []);

  function setSettings(s: Settings) {
    const validated = parseSettings(s);
    setSettingsState(validated);
    void saveStoredSettings(validated).catch((e) => notify(errorMessage(e)));
  }

  async function openSettings() {
    if (onSettingsPage || openingSettings.current === locationKey) return;
    openingSettings.current = locationKey;
    try {
      if (readerOpen) {
        await savePendingReaderProgress('Saving your reading position took too long. Try again.');
      }
      if (activeLocation.current === locationKey) {
        navigate(settingsPath, { state: { backToPreviousPage: true } });
      }
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      if (openingSettings.current === locationKey) openingSettings.current = null;
    }
  }

  useEffect(() => {
    if (serverLibraryEnabled) return;
    setServerLibraryOpen(false);
    serverDownload.current?.abort();
  }, [serverLibraryEnabled]);

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      document.documentElement.classList.toggle(
        'dark',
        settings.theme === 'dark' || (settings.theme === 'system' && media.matches),
      );
      document.documentElement.classList.toggle('reduced', settings.reduced);
      const scale =
        typeof settings.fontSizeScale === 'number' && Number.isFinite(settings.fontSizeScale)
          ? settings.fontSizeScale
          : 1;
      const uiSize = settings.fontSizeUi ?? Math.round(15 * scale);
      document.documentElement.style.setProperty('--font-size-ui', `${uiSize}px`);
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [settings]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  const importBlocked = importState.status === 'discovering' || importState.status === 'preview';

  async function archiveSource(
    path: string,
    options: { signal: AbortSignal; update: (scan: ScanState) => void },
  ) {
    const folder = await desktopAPI.stageComicArchive?.(path, options.signal, (progress) => {
      options.update({ ...progress, phase: 'discover' });
    });
    if (!folder) throw new Error('Archive import is unavailable.');
    options.signal.throwIfAborted();
    return fromDesktopFolder(folder, options);
  }

  async function pick(m?: Summary | Manga) {
    if (importBlocked) return;
    pending.current = m;
    if (desktopAPI.isDesktop) {
      let folderPath: string | null = null;
      try {
        folderPath = await desktopAPI.selectFolder();
      } catch {
        // dialog error
      }
      if (!folderPath) return;
      await discover(async (opts) => [await fromDesktopFolder(folderPath!, opts)], m);
      return;
    }
    const picker = (window as unknown as { showDirectoryPicker?: () => Promise<Directory> })
      .showDirectoryPicker;
    const standard = () => {
      if (fileInput.current && 'webkitdirectory' in fileInput.current) fileInput.current.click();
      else imageInput.current?.click();
    };
    if (!picker || window.self !== window.top || standardOnly.current) {
      standard();
      return;
    }
    try {
      const handle = await picker.call(window);
      await discover(async (options) => [await fromHandle(handle, options)], m);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      standardOnly.current = true;
      if (navigator.userActivation?.isActive) standard();
      else notify('Direct folder selection is unavailable. Click again to use standard selection.');
    }
  }

  async function reindexFolder(manga: Summary) {
    if (refreshingFolders.current.has(manga.id)) return;
    refreshingFolders.current.add(manga.id);
    try {
      await refreshFolder(manga);
      notify('Folder refreshed.');
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      refreshingFolders.current.delete(manga.id);
    }
  }

  async function relink(m: Summary | Manga): Promise<boolean> {
    if (importBlocked) return false;
    if (desktopAPI.isDesktop) {
      if (m.localPath) {
        const ok = await access(m, true);
        if (ok) {
          setAccessCacheEntry(m.id, true);
          await refresh();
          return true;
        }
      }
      await pick(m);
      return true;
    }

    if (sessionFiles.has(m.id)) {
      setAccessCacheEntry(m.id, true);
      return true;
    }

    const handle = (m as any).handle;
    if (handle && typeof handle.requestPermission === 'function') {
      try {
        const res = await handle.requestPermission({ mode: 'read' });
        if (res === 'granted') {
          setAccessCacheEntry(m.id, true);
          clearDirHandleCache(m.id);
          await refresh();
          broadcastSync({ type: 'library', id: m.id });
          return true;
        }
      } catch {
        // Dismissed or denied, fallback directly to folder picker in same user gesture
      }
    }

    await pick(m);
    return false;
  }

  const drop = (items: DataTransferItem[]) => {
    if (importBlocked) return;
    void discover(async (options) => {
      const read = droppedSources(items, options);
      return await read();
    });
  };

  function downloadServerBook(connection: OpdsConnection, book: OpdsBook) {
    if (!serverLibraryEnabled || importBlocked) return false;
    const controller = new AbortController();
    serverDownload.current = controller;
    void discover(async (options) => [
      await downloadOpdsBook(connection, book, {
        ...options,
        signal: AbortSignal.any([options.signal, controller.signal]),
      }),
    ]).finally(() => {
      if (serverDownload.current === controller) serverDownload.current = undefined;
    });
    if (pathname === libraryPath || onSettingsPage) navigate('/');
    return true;
  }

  const serverSession = useServerSession(
    serverLibraryEnabled,
    downloadServerBook,
    settings.direction,
  );
  const libraryProps = {
    discovery: importState.status === 'discovering' ? importState.scan : undefined,
    indexing: importState.status === 'indexing',
    drop,
    cancel,
    openServerLibrary: serverLibraryEnabled ? () => setServerLibraryOpen(true) : undefined,
  };
  const home = <Library key="home" {...libraryProps} />;

  useEffect(() => {
    if (!desktopAPI.isDesktop || !desktopAPI.onDragDrop) return;
    return desktopAPI.onDragDrop((paths) => {
      if (paths.length) setPendingDesktopDrops((queued) => [...queued, paths]);
    });
  }, []);

  useEffect(() => {
    if (importBlocked || !pendingDesktopDrops.length) return;
    const [paths] = pendingDesktopDrops;
    setPendingDesktopDrops((queued) => queued.slice(1));
    void discover(async (options) => {
      const sources = [];
      for (const path of paths) {
        options.signal?.throwIfAborted();
        try {
          const source = /\.(?:cbz|zip|pdf)$/i.test(path)
            ? await archiveSource(path, options)
            : await fromDesktopFolder(path, options);
          sources.push(source);
        } catch (error) {
          if (options.signal?.aborted) break;
          console.warn('Failed to import dropped folder:', path, error);
        }
      }
      return sources;
    });
  }, [importBlocked, discover, pendingDesktopDrops]);

  useEffect(() => {
    const context = (
      document as unknown as {
        modelContext?: { registerTool: (tool: unknown, options: unknown) => Promise<void> };
      }
    ).modelContext;
    if (!context) return;
    const lifecycle = new AbortController();
    void Promise.resolve(
      context.registerTool(
        {
          name: 'list_local_manga',
          description: 'Read local library titles and chapter progress.',
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          annotations: { readOnlyHint: true, untrustedContentHint: true },
          execute: async (input: unknown) => {
            if (!input || typeof input !== 'object' || Object.keys(input).length)
              throw new Error('Expected an empty object.');
            return (await listLibrary()).map((m) => ({
              id: m.id,
              title: m.title,
              chapters: m.chapterCount,
              read: m.chaptersRead,
            }));
          },
        },
        { signal: lifecycle.signal },
      ),
    ).catch(() => {});
    return () => lifecycle.abort();
  }, []);

  function exportReport() {
    if (importState.status !== 'complete') return;
    const report = importState.report;
    const reportRid =
      'reportRid' in report && typeof report.reportRid === 'number' ? report.reportRid : undefined;
    const text =
      reportRid === undefined
        ? report.issues.map((issue) => issue.path + ': ' + issue.reason).join('\n')
        : '';
    if (desktopAPI.isDesktop && desktopAPI.saveFileDialog) {
      void desktopAPI
        .saveFileDialog('manga-report.txt', text, reportRid)
        .then((saved) => {
          if (saved) notify('Report saved.');
        })
        .catch((e) => notify(errorMessage(e)));
      return;
    }
    downloadBlob(new Blob([text], { type: 'text/plain' }), 'manga-report.txt');
  }

  return (
    <AppContext.Provider
      value={{
        settings,
        setSettings,
        library,
        refresh,
        notify,
        pick,
        relink,
        reindexFolder,
        watchedFolders,
        openSettings,
      }}
    >
      {desktopAPI.isDesktop && <DesktopTitleBar />}
      <input
        className="manga-folder-input"
        hidden
        ref={fileInput}
        type="file"
        multiple
        {...{ webkitdirectory: '' }}
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length) void discover(async () => fromFiles(files), pending.current);
          e.target.value = '';
        }}
      />
      <input
        className="manga-files-input"
        hidden
        ref={imageInput}
        type="file"
        multiple
        accept="image/*,.heic,.heif,.tif,.tiff"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length) void discover(async () => fromFiles(files), pending.current);
          e.target.value = '';
        }}
      />
      <ServerLibraryContext.Provider value={serverSession}>
        {ready ? (
          <Suspense
            fallback={
              <div className="loading-screen">
                <LoaderCircle className="spin" /> Opening…
              </div>
            }
          >
            <Routes>
              <Route path="/bookmarks" element={<BookmarksPage />} />
              <Route path="/" element={home} />
              <Route path="/index.html" element={home} />
              <Route path={settingsPath} element={<SettingsPage />} />
              <Route path={statsPath} element={<YourStatsPage />} />
              <Route
                path={libraryPath}
                element={<Library key="collection" {...libraryProps} collectionOnly />}
              />
              <Route path="/read/:mangaId" element={<Reader importPending={busy} />} />
              <Route path="/manga/:slug/info" element={<MangaDetails />} />
              <Route path="/:slug" element={<MangaDetails />} />
              <Route path="/:slug/:chapterSegment" element={<Reader importPending={busy} />} />
              <Route path="*" element={home} />
            </Routes>
          </Suspense>
        ) : (
          <div className="loading-screen">
            <LoaderCircle className="spin" /> Opening your library…
          </div>
        )}
        {serverLibraryOpen && <ServerLibrary onClose={() => setServerLibraryOpen(false)} />}
      </ServerLibraryContext.Provider>
      {importState.status === 'preview' && (
        <ImportDialog
          sources={importState.preview.sources}
          target={importState.preview.target}
          library={library}
          onClose={dismissImport}
          onImport={confirmImport}
        />
      )}
      {importReceipt && !importBlocked ? (
        <ImportComplete pendingTitles={importReceipt.titles} onClose={importReceipt.dismiss} />
      ) : importState.status === 'complete' && !readerOpen ? (
        <ImportComplete
          titles={importState.report.titles}
          issues={importState.report.issues}
          issueCount={
            'issueCount' in importState.report && typeof importState.report.issueCount === 'number'
              ? importState.report.issueCount
              : undefined
          }
          onClose={dismissImport}
          onExport={exportReport}
          onRetry={() => confirmImport(importState.report.retry)}
        />
      ) : null}
      {updateReady && !readerOpen && (
        <div className="update-banner" role="status">
          A new Reader version is ready.{' '}
          <button
            className="btn blue apply-update-btn"
            disabled={updating || busy}
            onClick={async () => {
              setUpdating(true);
              setUpdateError('');
              try {
                await applyUpdate();
              } catch (e) {
                setUpdateError(errorMessage(e));
              } finally {
                setUpdating(false);
              }
            }}
          >
            {updating ? 'Saving & reloading…' : busy ? 'Finish importing first' : 'Save & reload'}
          </button>
          {updateError && <span role="alert">{updateError}</span>}
          <details className="update-help">
            <summary className="manual-update-help-toggle">Need to refresh manually?</summary>
            <p>
              Return to your library first to save your reading position. Then press{' '}
              <strong>Ctrl + Shift + R</strong> on Windows/Linux, or <strong>⌘ + Shift + R</strong>{' '}
              in Chrome/Firefox on Mac. In Safari on Mac, use <strong>⌘ + Option + R</strong>.
            </p>
            <p>
              On mobile, or if the old version remains: close every Reader tab and app window, then
              reopen Reader while online.
            </p>
            <p>
              Do not clear site data—it contains your saved library and progress. Selected folders
              may need re-linking after reloading.
            </p>
          </details>
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
          <button
            className="btn icon close-btn dismiss-notification-btn"
            onClick={() => notify('')}
            aria-label="Dismiss notification"
          >
            <X size={16} />
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}
