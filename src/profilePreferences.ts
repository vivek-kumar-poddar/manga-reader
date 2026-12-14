import { useMemo, useSyncExternalStore } from 'react';

const event = 'manga-reader:profile-preferences';
let revision = 0;
let subscribers = 0;

export function profileChanged() {
  revision++;
  window.dispatchEvent(new Event(event));
}

function subscribe(listener: () => void) {
  if (subscribers++ === 0) window.addEventListener('storage', profileChanged);
  window.addEventListener(event, listener);
  return () => {
    window.removeEventListener(event, listener);
    if (--subscribers === 0) window.removeEventListener('storage', profileChanged);
  };
}

export function useProfileRevision() {
  return useSyncExternalStore(subscribe, () => revision);
}

function rawProfile(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parseProfile<T>(raw: string | null, fallback: T): T {
  try {
    return JSON.parse(raw ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

export function readProfile<T>(key: string, fallback: T): T {
  return parseProfile(rawProfile(key), fallback);
}

export function useProfileValue<T>(key: string, fallback: T): T {
  const raw = useSyncExternalStore(subscribe, () => rawProfile(key));
  return useMemo(() => parseProfile(raw, fallback), [raw, fallback]);
}

export function writeProfile(key: string, value: unknown) {
  if (value === undefined) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(value));
  profileChanged();
}

export function clearTitleProfile(prefix: string, id?: string) {
  try {
    if (id !== undefined) {
      localStorage.removeItem(prefix + id);
    } else {
      for (let index = localStorage.length - 1; index >= 0; index--) {
        const key = localStorage.key(index);
        if (key?.startsWith(prefix)) localStorage.removeItem(key);
      }
    }
    profileChanged();
  } catch {
    // Library removal remains independent of local preferences.
  }
}
