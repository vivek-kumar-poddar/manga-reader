import { useEffect } from 'react';
import { onMangaDelete } from './sync';

const prefix = 'reader:time:';
const last = 'reader:last';

export function lastTitle() {
  try {
    return localStorage.getItem(last);
  } catch {
    return null;
  }
}

function duration(id: string) {
  try {
    return Number(localStorage.getItem(prefix + id)) || 0;
  } catch {
    return 0;
  }
}

export function readingTime(id: string) {
  const ms = duration(id);
  const minutes = Math.floor(ms / 60000);
  if (!ms) return 'Time untracked';
  if (!minutes) return 'Under 1 min';
  return minutes < 60
    ? minutes + ' min'
    : Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min';
}

export function clearReadingTime(id?: string) {
  try {
    if (!id || lastTitle() === id) localStorage.removeItem(last);
    if (id) localStorage.removeItem(prefix + id);
    else
      for (const key of Object.keys(localStorage))
        if (key.startsWith(prefix)) localStorage.removeItem(key);
  } catch {
    /* Storage may be disabled. */
  }
}
onMangaDelete(clearReadingTime);

export function useReadingTime(id: string, ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    let start: number | undefined;
    function tick() {
      const now = performance.now();
      const active =
        !document.hidden && document.hasFocus() && !document.querySelector('[role="dialog"]');
      try {
        if (start !== undefined)
          localStorage.setItem(prefix + id, String(duration(id) + Math.min(now - start, 30000)));
        if (active && start === undefined) localStorage.setItem(last, id);
      } catch {
        /* Reading must work even without local storage. */
      }
      start = active ? now : undefined;
    }
    tick();
    const timer = setInterval(tick, 15000);
    const events = ['focus', 'blur', 'pagehide', 'pageshow', 'visibilitychange'];
    events.forEach((name) => window.addEventListener(name, tick));
    const observer = new MutationObserver(tick);
    observer.observe(document.body, { childList: true });
    return () => {
      observer.disconnect();
      clearInterval(timer);
      events.forEach((name) => window.removeEventListener(name, tick));
      tick();
    };
  }, [id, ready]);
}
