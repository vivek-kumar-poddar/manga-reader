import { useEffect, useSyncExternalStore } from 'react';
import {
  clearTracker,
  localDay,
  offsetDay,
  readTracker,
  saveTracker,
  trackerGeneration,
  type AppTime,
  type ChapterVisit,
  type TitleActivity,
} from './trackerStorage';

const preferenceKey = 'reader:personal-tracker-enabled';
const idleAfterMs = 5 * 60_000;
const saveIntervalMs = 5000;
const subscribers = new Set<() => void>();

let enabled = true;
try {
  enabled = localStorage.getItem(preferenceKey) !== 'false';
} catch {
  // The preference still works for this session.
}

function updatePreference(value: boolean) {
  if (value === enabled) return;
  enabled = value;
  for (const callback of subscribers) callback();
}

function subscribe(callback: () => void) {
  subscribers.add(callback);
  return () => subscribers.delete(callback);
}

export function useTrackerEnabled() {
  return useSyncExternalStore(subscribe, () => enabled);
}

export function setTrackerEnabled(value: boolean) {
  try {
    localStorage.setItem(preferenceKey, String(value));
  } catch {
    // The preference still works for this session.
  }
  updatePreference(value);
}

type ReaderTitle = Pick<TitleActivity, 'id' | 'title'>;
type ReaderChapter = ReaderTitle & Pick<ChapterVisit, 'chapter' | 'chapterId'>;
type Sample = { at: number; wallAt: number; focused: boolean; reading?: ReaderChapter };
let reader: ReaderChapter | undefined;
let sample: Sample | undefined;
let running = false;
let suspended = false;
let resetPending = false;
let lastInput = 0;
let totals: AppTime = { openMs: 0, idleMs: 0 };
let activity = new Map<string, TitleActivity>();
let dailyTime = new Map<string, number>();
let chapterVisits = new Map<string, ChapterVisit>();
let generation: number | undefined;
let writing: Promise<void> | undefined;

function titleActivity(title: ReaderTitle) {
  let entry = activity.get(title.id);
  if (!entry) {
    entry = { id: title.id, title: title.title, readingMs: 0, paths: new Set() };
    activity.set(title.id, entry);
  }
  return entry;
}

function trackDailyTime(start: number, duration: number) {
  const end = start + duration;
  for (let at = start; at < end;) {
    const date = new Date(at);
    const day = localDay(date);
    const next = Math.min(end, offsetDay(date, 1).getTime());
    dailyTime.set(day, (dailyTime.get(day) ?? 0) + next - at);
    at = next;
  }
}

function appendChapterVisit(visit: ChapterVisit) {
  const key = JSON.stringify([visit.day, visit.id, visit.chapterId]);
  if ((chapterVisits.get(key)?.at ?? 0) < visit.at) chapterVisits.set(key, visit);
}

function checkpoint(now = performance.now()) {
  if (sample) {
    const elapsed = now - sample.at;
    const active = sample.focused
      ? Math.max(0, Math.min(now, lastInput + idleAfterMs) - sample.at)
      : 0;
    totals.openMs += elapsed;
    totals.idleMs += elapsed - active;
    if (sample.reading && active > 0) {
      titleActivity(sample.reading).readingMs += active;
      trackDailyTime(sample.wallAt, active);
    }
  }
  const focused = !document.hidden && document.hasFocus();
  const reading = focused && !document.querySelector('[role="dialog"]') ? reader : undefined;
  sample =
    running && enabled && !suspended && !resetPending
      ? { at: now, wallAt: Date.now(), focused, reading }
      : undefined;
  if (sample?.reading) {
    for (const record of visiblePages.values()) record();
  }
}

async function flush() {
  while (writing) await writing;
  if (resetPending || (!totals.openMs && !activity.size && !chapterVisits.size)) return;
  const time = totals;
  const batch = activity;
  const days = dailyTime;
  const visits = chapterVisits;
  totals = { openMs: 0, idleMs: 0 };
  activity = new Map();
  dailyTime = new Map();
  chapterVisits = new Map();

  const persist = async () => {
    try {
      generation ??= await trackerGeneration();
      const next = await saveTracker(
        generation,
        time,
        Array.from(batch.values()),
        days,
        visits.values(),
      );
      if (next !== generation) {
        generation = next;
        // A reset in another window invalidates everything queued before it.
        totals = { openMs: 0, idleMs: 0 };
        activity.clear();
        dailyTime.clear();
        chapterVisits.clear();
        sample = undefined;
        checkpoint();
      }
    } catch (error) {
      totals.openMs += time.openMs;
      totals.idleMs += time.idleMs;
      for (const entry of batch.values()) {
        const pending = titleActivity(entry);
        pending.readingMs += entry.readingMs;
        for (const path of entry.paths) pending.paths.add(path);
      }
      for (const [day, ms] of days) dailyTime.set(day, (dailyTime.get(day) ?? 0) + ms);
      for (const visit of visits.values()) appendChapterVisit(visit);
      throw error;
    }
  };
  const pending = persist();
  writing = pending;
  try {
    await pending;
  } finally {
    if (writing === pending) writing = undefined;
  }
}

export async function getPersonalStats() {
  checkpoint();
  await flush();
  const stats = await readTracker();
  generation ??= stats.time.generation;
  return stats;
}

export async function resetPersonalStats() {
  checkpoint();
  resetPending = true;
  checkpoint();
  try {
    await writing?.catch(() => {});
    generation = await clearTracker();
    totals = { openMs: 0, idleMs: 0 };
    activity.clear();
    dailyTime.clear();
    chapterVisits.clear();
  } finally {
    resetPending = false;
    checkpoint();
  }
}

function saveInBackground() {
  void flush().catch(() => {
    // Retry at the next checkpoint. Reader actions are independent of stats storage.
  });
}

export function usePersonalTracker() {
  useEffect(() => {
    running = true;
    lastInput = performance.now();
    checkpoint();
    if (enabled)
      void trackerGeneration()
        .then((value) => (generation ??= value))
        .catch(() => {});

    function input() {
      if (!enabled || document.hidden || !document.hasFocus()) return;
      const now = performance.now();
      if (now >= lastInput + idleAfterMs) checkpoint(now);
      lastInput = now;
    }
    function focus() {
      checkpoint();
      if (document.hasFocus()) lastInput = performance.now();
      saveInBackground();
    }
    function pagehide() {
      suspended = true;
      checkpoint();
      saveInBackground();
    }
    function pageshow() {
      suspended = false;
      focus();
    }
    function storage(event: StorageEvent) {
      if (event.key === preferenceKey) updatePreference(event.newValue !== 'false');
    }

    const unsubscribe = subscribe(() => {
      checkpoint();
      if (enabled) lastInput = performance.now();
      saveInBackground();
    });
    const dialogs = new MutationObserver(() => checkpoint());
    dialogs.observe(document.body, { childList: true });
    const inputs = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'wheel'];
    inputs.forEach((event) => window.addEventListener(event, input, { passive: true }));
    window.addEventListener('focus', focus);
    window.addEventListener('blur', focus);
    window.addEventListener('pagehide', pagehide);
    window.addEventListener('pageshow', pageshow);
    window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', focus);
    const timer = window.setInterval(() => {
      checkpoint();
      saveInBackground();
    }, saveIntervalMs);
    return () => {
      running = false;
      checkpoint();
      saveInBackground();
      clearInterval(timer);
      unsubscribe();
      dialogs.disconnect();
      inputs.forEach((event) => window.removeEventListener(event, input));
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', focus);
      window.removeEventListener('pagehide', pagehide);
      window.removeEventListener('pageshow', pageshow);
      window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', focus);
    };
  }, []);
}

export function useTrackReader(
  id: string,
  title: string,
  chapterId: string,
  chapter: string,
  ready: boolean,
) {
  useEffect(() => {
    if (!ready) return;
    reader = { id, title, chapterId, chapter };
    checkpoint();
    return () => {
      reader = undefined;
      checkpoint();
      saveInBackground();
    };
  }, [id, title, chapterId, chapter, ready]);
}

const watchedPages = new Map<Element, () => void>();
const visiblePages = new Map<Element, () => void>();
let pageObserver: IntersectionObserver | undefined;

export function observeTrackedPage(
  image: HTMLImageElement,
  mangaId: string,
  chapterId: string,
  path: string,
) {
  let recordedGeneration: number | undefined;
  let recordedDay: string | undefined;
  const record = () => {
    const reading = sample?.reading;
    if (
      reading?.id !== mangaId ||
      reading.chapterId !== chapterId ||
      !image.complete ||
      !image.naturalWidth
    )
      return;
    const currentGeneration = generation ?? 0;
    if (recordedGeneration !== currentGeneration) {
      titleActivity(reading).paths.add(path);
      recordedGeneration = currentGeneration;
      recordedDay = undefined;
    }
    if (performance.now() >= lastInput + idleAfterMs) return;
    const at = Date.now();
    const day = localDay(new Date(at));
    if (recordedDay === day) return;
    appendChapterVisit({ ...reading, at, day });
    recordedDay = day;
  };

  pageObserver ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const callback = watchedPages.get(entry.target);
        if (callback && entry.isIntersecting && entry.intersectionRect.height > 0) {
          visiblePages.set(entry.target, callback);
          callback();
        } else {
          visiblePages.delete(entry.target);
        }
      }
    },
    { threshold: [0, 0.01] },
  );
  watchedPages.set(image, record);
  pageObserver.observe(image);
  const loaded = () => visiblePages.get(image)?.();
  image.addEventListener('load', loaded);
  return () => {
    image.removeEventListener('load', loaded);
    pageObserver?.unobserve(image);
    watchedPages.delete(image);
    visiblePages.delete(image);
    if (!watchedPages.size) {
      pageObserver?.disconnect();
      pageObserver = undefined;
    }
  };
}
