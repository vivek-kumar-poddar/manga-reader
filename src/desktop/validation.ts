import { clamp, isRecord, ValidationError } from '../validationHelpers';
import { parseEndAction, parseSharedSettings } from '../settingsFields';
import { defaults, type Manga, type Page, type Position, type Settings } from '../model';
import { findPageByPath, findUniquePageByName } from '../readingPosition';

export { ValidationError };

export function matchingPosition(
  saved: Position | undefined,
  pages: Page[] | undefined,
  oldPages?: Page[],
): Position | undefined {
  if (!saved || !pages?.length) return undefined;
  if (saved.path) {
    const matched = findPageByPath(pages, saved.path);
    if (matched >= 0) return { ...saved, page: matched, path: pages[matched].path };
    const old = oldPages?.[saved.page];
    const byOld = old ? findUniquePageByName(pages, old.name) : -1;
    if (byOld >= 0) return { ...saved, page: byOld, path: pages[byOld].path };
  }
  if (Number.isInteger(saved.page) && saved.page >= 0 && saved.page < pages.length) {
    return { ...saved, path: pages[saved.page]?.path };
  }
  return undefined;
}

export function parseSettings(v: unknown): Settings {
  if (!isRecord(v)) return { ...defaults };
  return {
    ...parseSharedSettings(v),
    maxWidth: v.maxWidth === 0 ? 0 : Math.round(clamp(v.maxWidth, 320, 2400, defaults.maxWidth)),
    customSeconds: typeof v.customSeconds === 'boolean' ? v.customSeconds : defaults.customSeconds,
    resumeDelay: clamp(v.resumeDelay, 0, 30, defaults.resumeDelay),
    endAction: parseEndAction(v.endAction, defaults.endAction),
    fontSizeTitle: Math.round(clamp(v.fontSizeTitle, 14, 72, defaults.fontSizeTitle)),
    fontSizeUi: Math.round(clamp(v.fontSizeUi, 12, 48, defaults.fontSizeUi)),
    fontSizeButton: Math.round(clamp(v.fontSizeButton, 12, 48, defaults.fontSizeButton)),
    fontSizeScale:
      Math.round(clamp(v.fontSizeScale, 0.8, 2, defaults.fontSizeScale ?? 1) * 10) / 10,
  };
}

export function validateBackup(value: unknown): { manga: Manga[]; settings: Settings } {
  const obj = typeof value === 'string' ? JSON.parse(value) : value;
  if (!isRecord(obj)) {
    throw new ValidationError('Backup must be an object.');
  }
  if (obj.version !== 1 && obj.version !== 2) {
    throw new ValidationError('Invalid backup version. Supported versions: 1, 2.');
  }
  if (!Array.isArray(obj.manga)) {
    throw new ValidationError('Backup manga list must be an array.');
  }
  return {
    manga: obj.manga as Manga[],
    settings: parseSettings(obj.settings),
  };
}
