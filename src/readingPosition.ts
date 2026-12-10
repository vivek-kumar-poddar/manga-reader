import type { Page } from './model';

export function findUniquePageByName(pages: readonly Page[], name: string): number {
  const first = pages.findIndex((page) => page.name === name);
  return first >= 0 && !pages.some((page, index) => index > first && page.name === name)
    ? first
    : -1;
}

export function findPageByPath(
  pages: readonly Page[],
  path: string,
  matchEmptyName = false,
): number {
  const exact = pages.findIndex((page) => page.path === path);
  if (exact >= 0) return exact;
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name || matchEmptyName ? findUniquePageByName(pages, name) : -1;
}
