import { defaults, type Manga, type Page, type Position, type Settings } from '../model';
import { desktopAPI } from '../tauriBridge';

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function matchingPosition(
  saved: Position | undefined,
  pages: Page[] | undefined,
  oldPages?: Page[],
): Position | undefined {
  if (!saved || !pages?.length) return undefined;
  if (saved.path) {
    const exact = pages.findIndex((p) => p.path === saved.path);
    if (exact >= 0) return { ...saved, page: exact };
    const name = saved.path.split('/').at(-1);
    const byName = name ? pages.filter((p) => p.name === name) : [];
    if (byName.length === 1) {
      return { ...saved, page: pages.indexOf(byName[0]), path: byName[0].path };
    }
    if (oldPages?.length) {
      const old = oldPages[saved.page];
      const byOld = old ? pages.filter((p) => p.name === old.name) : [];
      if (byOld.length === 1) {
        return { ...saved, page: pages.indexOf(byOld[0]), path: byOld[0].path };
      }
    }
  }
  if (Number.isInteger(saved.page) && saved.page >= 0 && saved.page < pages.length) {
    return { ...saved, path: pages[saved.page]?.path };
  }
  return undefined;
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function parseSettings(value: unknown): Settings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...defaults };
  }
  const v = value as Record<string, unknown>;
  const shelfSort =
    v.shelfSort === 'recent' ||
    v.shelfSort === 'title' ||
    v.shelfSort === 'added' ||
    v.shelfSort === 'progress'
      ? v.shelfSort
      : undefined;
  const fontSizeScale =
    typeof v.fontSizeScale === 'number' && Number.isFinite(v.fontSizeScale)
      ? Math.round(clamp(v.fontSizeScale, 0.8, 2.0, 1) * 10) / 10
      : defaults.fontSizeScale;

  return {
    ...(shelfSort ? { shelfSort } : {}),
    theme:
      v.theme === 'light' || v.theme === 'dark' || v.theme === 'system' ? v.theme : defaults.theme,
    mode: v.mode === 'continuous' || v.mode === 'single' ? v.mode : defaults.mode,
    layout:
      v.layout === 'width' || v.layout === 'height' || v.layout === 'auto' || v.layout === 'max'
        ? v.layout
        : defaults.layout,
    maxWidth: Math.round(clamp(v.maxWidth, 320, 2400, defaults.maxWidth)),
    seconds: clamp(v.seconds, 0.2, 60, defaults.seconds),
    advance: typeof v.advance === 'boolean' ? v.advance : defaults.advance,
    reduced: typeof v.reduced === 'boolean' ? v.reduced : defaults.reduced,
    lowQuality: typeof v.lowQuality === 'boolean' ? v.lowQuality : defaults.lowQuality,
    customSeconds: typeof v.customSeconds === 'boolean' ? v.customSeconds : defaults.customSeconds,
    autoHideBars: typeof v.autoHideBars === 'boolean' ? v.autoHideBars : defaults.autoHideBars,
    resumeDelay: clamp(v.resumeDelay, 0, 30, defaults.resumeDelay),
    direction: v.direction === 'ltr' || v.direction === 'rtl' ? v.direction : defaults.direction,
    spread: typeof v.spread === 'boolean' ? v.spread : defaults.spread,
    singleCover: typeof v.singleCover === 'boolean' ? v.singleCover : defaults.singleCover,
    endAction:
      v.endAction === 'next' || v.endAction === 'stop' || v.endAction === 'replay'
        ? v.endAction
        : defaults.endAction,
    fontSizeTitle: Math.round(clamp(v.fontSizeTitle, 14, 72, defaults.fontSizeTitle)),
    fontSizeUi: Math.round(clamp(v.fontSizeUi, 12, 48, defaults.fontSizeUi)),
    fontSizeButton: Math.round(clamp(v.fontSizeButton, 12, 48, defaults.fontSizeButton)),
    fontSizeScale,
    confirmDelete: typeof v.confirmDelete === 'boolean' ? v.confirmDelete : defaults.confirmDelete,
  };
}

export function validateBackup(value: unknown): { manga: Manga[]; settings: Settings } {
  const raw = typeof value === 'string' ? JSON.parse(value) : value;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError('Backup must be an object.');
  }
  const obj = raw as Record<string, unknown>;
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

export async function validateBackupAsync(
  value: unknown,
): Promise<{ manga: Manga[]; settings: Settings }> {
  const jsonStr = typeof value === 'string' ? value : JSON.stringify(value);
  if (desktopAPI.validateBackup) {
    const validated = (await desktopAPI.validateBackup(jsonStr)) as {
      manga: Manga[];
      settings: Settings;
    };
    return {
      manga: validated.manga || [],
      settings: parseSettings(validated.settings),
    };
  }
  return validateBackup(value);
}
