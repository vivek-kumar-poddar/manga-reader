export function chapterNameFromPath(path: string): string {
  const separator = path.lastIndexOf('/');
  return separator < 0 ? 'Root pages' : path.slice(0, separator).replaceAll('/', ' / ');
}

export function isRootCover(path: string): boolean {
  return !path.includes('/') && /^(thumbnail|cover)\./i.test(path);
}
