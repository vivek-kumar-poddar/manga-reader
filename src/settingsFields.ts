import { clampPlaybackSeconds } from './playbackSettings';
import { defaults, type Settings } from './model';

export function parseSharedSettings(value: Record<string, unknown>) {
  const { shelfSort, theme, layout } = value;
  return {
    mode: value.mode === 'continuous' || value.mode === 'single' ? value.mode : defaults.mode,
    direction:
      value.direction === 'ltr' || value.direction === 'rtl' ? value.direction : defaults.direction,
    seconds:
      typeof value.seconds === 'number' && Number.isFinite(value.seconds)
        ? clampPlaybackSeconds(value.seconds)
        : defaults.seconds,
    ...(shelfSort === 'recent' ||
    shelfSort === 'title' ||
    shelfSort === 'added' ||
    shelfSort === 'progress'
      ? { shelfSort }
      : {}),
    theme: theme === 'light' || theme === 'dark' || theme === 'system' ? theme : defaults.theme,
    layout:
      layout === 'width' || layout === 'height' || layout === 'auto' || layout === 'max'
        ? layout
        : defaults.layout,
    advance: typeof value.advance === 'boolean' ? value.advance : defaults.advance,
    reduced: typeof value.reduced === 'boolean' ? value.reduced : defaults.reduced,
    lowQuality: typeof value.lowQuality === 'boolean' ? value.lowQuality : defaults.lowQuality,
    autoHideBars:
      typeof value.autoHideBars === 'boolean' ? value.autoHideBars : defaults.autoHideBars,
    spread: typeof value.spread === 'boolean' ? value.spread : defaults.spread,
    singleCover: typeof value.singleCover === 'boolean' ? value.singleCover : defaults.singleCover,
    confirmDelete:
      typeof value.confirmDelete === 'boolean'
        ? value.confirmDelete
        : (defaults.confirmDelete ?? false),
  } satisfies Partial<Settings>;
}

export function parseEndAction(value: unknown, fallback: Settings['endAction']) {
  return value === 'stop' || value === 'replay' || value === 'next' ? value : fallback;
}
