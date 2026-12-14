import { limits } from './limits';
import { desktopAPI, isDesktop } from './tauriBridge';

declare const __APP_VERSION__: string | undefined;
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.0.0';
let registration: ServiceWorkerRegistration | undefined;
let applying = false;
let updateAvailable = false;

export const hasUpdate = () => updateAvailable;

function announce() {
  window.dispatchEvent(new Event('reader-update-ready'));
}

async function withTimeout<T>(task: Promise<T>, message: string) {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), limits.updateTimeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}

export function savePendingReaderProgress(message: string) {
  const tasks: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent('reader-save-progress', { detail: tasks }));
  return withTimeout(Promise.all(tasks), message);
}

export async function applyUpdate() {
  if (applying) return;
  applying = true;
  try {
    await savePendingReaderProgress('Saving took too long. Try again before refreshing.');

    // On Desktop, download and install the signed release via Tauri updater
    if (isDesktop || desktopAPI.isDesktop) {
      if (desktopAPI.installUpdate) {
        await desktopAPI.installUpdate();
      }
      return;
    }

    // Another tab may already have activated the worker advertised by this banner.
    const worker = registration?.waiting;
    if (worker && worker.state !== 'activated')
      await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          clearTimeout(timer);
          worker.removeEventListener('statechange', changed);
          navigator.serviceWorker.removeEventListener('controllerchange', controlled);
          error ? reject(error) : resolve();
        };
        const changed = () => {
          if (worker.state === 'activated') finish();
          else if (worker.state === 'redundant')
            finish(new Error('The update was replaced. Try again.'));
        };
        const controlled = () => finish();
        const timer = setTimeout(
          () =>
            finish(new Error('The update did not finish. Follow the manual refresh steps below.')),
          limits.updateTimeoutMs,
        );
        worker.addEventListener('statechange', changed);
        navigator.serviceWorker.addEventListener('controllerchange', controlled);
        try {
          worker.postMessage({ type: 'SKIP_WAITING' });
          changed();
        } catch (e) {
          finish(e instanceof Error ? e : new Error('Unable to activate the update.'));
        }
      });
    if (typeof location !== 'undefined') {
      location.reload();
    }
  } finally {
    applying = false;
  }
}

const watcherCleanups: Array<() => void> = [];
let watchersDisposed = false;

function cleanupUpdateWatchers() {
  watchersDisposed = true;
  while (watcherCleanups.length > 0) {
    try {
      watcherCleanups.pop()?.();
    } catch {
      // Ignore listener teardown errors
    }
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(cleanupUpdateWatchers);
}

// Desktop updater check initialization
if (isDesktop && typeof window !== 'undefined') {
  let lastDesktopCheck = 0;
  const checkDesktop = async () => {
    if (watchersDisposed) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (Date.now() - lastDesktopCheck < 30000) return;
    lastDesktopCheck = Date.now();
    try {
      const update = await desktopAPI.checkForUpdate?.();
      if (!watchersDisposed && update) {
        updateAvailable = true;
        announce();
      }
    } catch (e) {
      console.warn('Desktop update check error:', e);
    }
  };

  const onVisibility = () => void checkDesktop();
  const onOnline = () => void checkDesktop();
  const initialTimer = window.setTimeout(onVisibility, 3000);
  const pollInterval = window.setInterval(onVisibility, 60 * 60 * 1000);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  watcherCleanups.push(() => {
    window.clearTimeout(initialTimer);
    window.clearInterval(pollInterval);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onOnline);
  });
}

// Web ServiceWorker initialization (only when not desktop)
if ('serviceWorker' in navigator && import.meta.env.PROD && !isDesktop) {
  const appURL = new URL(document.baseURI);
  // Include the bare hosted URL: its server redirect is unavailable offline.
  const scope = appURL.pathname === '/manga-reader/' ? '/manga-reader' : appURL.pathname;
  void navigator.serviceWorker
    .register(new URL('sw.js', appURL), { scope, updateViaCache: 'none' })
    .then((reg) => {
      if (watchersDisposed) return;
      registration = reg;
      // Retire the narrower registration only after its replacement is usable.
      // Existing tabs keep their controller until navigation; no forced reload.
      const retireOldScope = async () => {
        if (scope === appURL.pathname || reg.active?.state !== 'activated') return;
        const registrations = await navigator.serviceWorker.getRegistrations();
        const old = registrations.find((entry) => entry.scope === appURL.href);
        if (old?.active?.scriptURL === new URL('sw.js', appURL).href) await old.unregister();
      };
      const migrate = () => {
        void retireOldScope().catch((e) => console.warn('Offline scope migration failed.', e));
      };
      migrate();
      const ready = () => {
        if (!watchersDisposed && reg.waiting) {
          updateAvailable = true;
          announce();
        }
      };
      // Keep the reload invitation if a different tab activates the new version.
      let hadController = !!navigator.serviceWorker.controller;
      const onControllerChange = () => {
        if (hadController && !applying) {
          updateAvailable = true;
          announce();
        }
        hadController = true;
      };
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
      let watchedWorker: ServiceWorker | null = null;
      const onWorkerStateChange = () => {
        if (watchedWorker?.state === 'installed') ready();
        if (watchedWorker?.state === 'activated') migrate();
      };
      const watch = () => {
        if (watchedWorker) {
          watchedWorker.removeEventListener('statechange', onWorkerStateChange);
        }
        watchedWorker = reg.installing;
        watchedWorker?.addEventListener('statechange', onWorkerStateChange);
      };
      ready();
      watch();
      reg.addEventListener('updatefound', watch);
      let last = 0;
      const check = () => {
        if (watchersDisposed || !navigator.onLine || document.hidden || Date.now() - last < 30000)
          return;
        last = Date.now();
        void reg
          .update()
          .then(ready)
          .catch(() => {});
      };
      check();
      document.addEventListener('visibilitychange', check);
      window.addEventListener('online', check);
      const swPollInterval = window.setInterval(check, 60000);
      watcherCleanups.push(() => {
        window.clearInterval(swPollInterval);
        document.removeEventListener('visibilitychange', check);
        window.removeEventListener('online', check);
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
        reg.removeEventListener('updatefound', watch);
        watchedWorker?.removeEventListener('statechange', onWorkerStateChange);
      });
    })
    .catch((e) => console.warn('Offline registration unavailable.', e));
}
