import { defaults, type Settings } from './model';

export const playbackKeys = [
  'seconds',
  'customSeconds',
  'endAction',
  'advance',
  'resumeDelay',
] as const;
export type PlaybackPatch = Partial<Pick<Settings, (typeof playbackKeys)[number]>>;

export const playbackSpeedPresets: readonly number[] = [2, 3, 4, 5];
export const minPlaybackSeconds = 0.5;
export const maxPlaybackSeconds = 120;

export function clampPlaybackSeconds(seconds: number): number {
  return Math.max(minPlaybackSeconds, Math.min(maxPlaybackSeconds, seconds));
}

export function parsePlaybackInput(value: string): number {
  return clampPlaybackSeconds(Number(value) || defaults.seconds);
}

export function selectPlaybackPreset(
  value: string,
  currentSeconds: number,
): Pick<Settings, 'customSeconds' | 'seconds'> {
  const customSeconds = value === 'custom';
  return { customSeconds, seconds: customSeconds ? currentSeconds : Number(value) };
}
