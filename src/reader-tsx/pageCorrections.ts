import type { Page } from '../model';
import { readProfile, useProfileValue, writeProfile } from '../profilePreferences';

export const correctionsPrefix = 'manga-reader:page-corrections:';
export type Correction = { rotation: 0 | 90 | 180 | 270; trim: number; split: boolean };
export type Corrections = Record<string, Correction>;
export const defaultCorrection: Correction = { rotation: 0, trim: 0, split: false };
const empty: Corrections = {};

export function usePageCorrections(id: string) {
  return useProfileValue(correctionsPrefix + id, empty);
}

export function savePageCorrection(id: string, path: string, correction: Correction) {
  const key = correctionsPrefix + id;
  const changes = { ...readProfile(key, empty) };
  if (correction.rotation || correction.trim || correction.split) {
    writeProfile(key, { ...changes, [path]: correction });
  } else {
    delete changes[path];
    writeProfile(key, Object.keys(changes).length ? changes : undefined);
  }
}

export function correctionFor(corrections: Corrections, path: string) {
  return Object.hasOwn(corrections, path) ? corrections[path] : undefined;
}

export function correctedDimensions(page: Pick<Page, 'width' | 'height'>, correction?: Correction) {
  if (!correction) return { width: page.width, height: page.height };
  const width = page.width || 800;
  const height = page.height || 1067;
  const sideways = correction.rotation === 90 || correction.rotation === 270;
  const trim = 1 - correction.trim * 2;
  return {
    width: ((sideways ? height : width) * trim) / (correction.split ? 2 : 1),
    height: (sideways ? width : height) * trim * (correction.split ? 2 : 1),
  };
}
