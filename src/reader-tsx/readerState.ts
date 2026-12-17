import type { Settings } from '../model';
import type { SaveProgressResult } from '../sync';

export interface ReaderState {
  s: Settings;
  ci: number;
  ready: boolean;
  allowed: boolean | null;
  page: number;
  zoom: number;
}

export interface ReaderActions {
  capture: () => void;
  flush: () => Promise<SaveProgressResult>;
  goChapter: (index: number, reset?: boolean) => Promise<void>;
  goPage: (n: number, user?: boolean) => void;
  step: (direction: number) => void;
  pause: () => void;
  updateWindow: (force?: boolean, targetPage?: number) => void;
  measure: (recomputeOnly?: boolean) => void;
}
