import { useEffect, useMemo, useState } from 'react';
import type { Summary } from '../model';

export type TitleOrganization = { tags: string[]; collections: string[] };
const prefix = 'manga-reader:title-organization:';
const changed = 'manga-reader:title-organization-changed';

export function organizationKey(label: string): string {
  return label.normalize('NFKC').toLowerCase();
}

export function organizationLabels(text: string): string[] {
  const labels = new Map<string, string>();
  for (const part of text.split(',')) {
    const label = part.trim();
    if (label) labels.set(organizationKey(label), label);
  }
  return [...labels.values()];
}

function loadLabels(value: unknown): string[] {
  return Array.isArray(value)
    ? organizationLabels(value.filter((label) => typeof label === 'string').join(','))
    : [];
}

export function readTitleOrganization(id: string): TitleOrganization {
  try {
    const value = JSON.parse(localStorage.getItem(prefix + id) ?? 'null');
    return { tags: loadLabels(value?.tags), collections: loadLabels(value?.collections) };
  } catch {
    return { tags: [], collections: [] };
  }
}

export function saveTitleOrganization(id: string, value: TitleOrganization) {
  if (value.tags.length || value.collections.length) {
    localStorage.setItem(prefix + id, JSON.stringify(value));
  } else {
    localStorage.removeItem(prefix + id);
  }
  window.dispatchEvent(new Event(changed));
}

export function clearTitleOrganization(id?: string) {
  try {
    if (id !== undefined) {
      localStorage.removeItem(prefix + id);
    } else {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith(prefix)) localStorage.removeItem(key);
      }
    }
    window.dispatchEvent(new Event(changed));
  } catch {
    // A restricted browser profile may not allow local storage.
  }
}

export function useTitleOrganization(library: Summary[], active: boolean) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!active) return;
    function refresh() {
      setRevision((value) => value + 1);
    }
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(prefix)) refresh();
    }
    window.addEventListener(changed, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(changed, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, [active]);

  return useMemo(() => {
    const byTitle = new Map<string, TitleOrganization>();
    const tags = new Map<string, string>();
    const collections = new Map<string, string>();
    if (active) {
      for (const manga of library) {
        const value = readTitleOrganization(manga.id);
        byTitle.set(manga.id, value);
        for (const label of value.tags) tags.set(organizationKey(label), label);
        for (const label of value.collections) collections.set(organizationKey(label), label);
      }
    }
    const sorted = (labels: Map<string, string>) =>
      [...labels.entries()].sort(([, a], [, b]) => a.localeCompare(b));
    return { byTitle, tags: sorted(tags), collections: sorted(collections) };
  }, [active, library, revision]);
}
