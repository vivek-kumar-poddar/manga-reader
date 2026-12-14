import { useRef, type Dispatch, type SetStateAction, type MutableRefObject } from 'react';
import type { Settings } from './model';
import { shortcutCode, useReaderBindings } from './reader-tsx/readerBindings';

export interface UseReaderKeysOptions {
  latest: MutableRefObject<{
    s: Settings;
    ci: number;
    ready: boolean;
    allowed: boolean | null;
    page: number;
    zoom: number;
  }>;
  actions: MutableRefObject<{
    pause: () => void;
    step: (direction: number) => void;
    goChapter: (index: number, reset?: boolean) => Promise<void>;
  }>;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  setBars: Dispatch<SetStateAction<{ top: boolean; bottom: boolean }>>;
  toggleBookmark: () => void;
  adjacentChapter: (delta: number) => number | undefined;
  changeZoom: (value: number) => void;
}

export function useReaderKeys({
  latest,
  actions,
  setPlaying,
  setBars,
  toggleBookmark,
  adjacentChapter,
  changeZoom,
}: UseReaderKeysOptions) {
  const keysHeld = useRef(new Set<string>());
  const navigatingRef = useRef(false);
  const bindings = useReaderBindings();

  function stepChapter(delta: number) {
    const target = adjacentChapter(delta);
    if (navigatingRef.current || target === undefined) return;
    navigatingRef.current = true;
    actions.current
      .goChapter(target)
      .catch((err) => {
        console.warn('Chapter navigation failed:', err);
      })
      .finally(() => {
        navigatingRef.current = false;
      });
  }

  const onKeyDown = (e: KeyboardEvent) => {
    keysHeld.current.add(e.code);
    actions.current.pause();
    if (
      e.defaultPrevented ||
      document.querySelector('[role="dialog"],[data-reader-dropdown]') ||
      (e.target as HTMLElement).closest?.('input,textarea,select,button,a,[contenteditable]')
    )
      return;
    if (e.key === 'Escape') {
      setPlaying(false);
      setBars({ top: true, bottom: true });
      return;
    }
    const code = shortcutCode(e);
    if (!code) return;
    const action = Object.entries(bindings).find(([, key]) => key === code)?.[0];
    if (!action) return;
    e.preventDefault();
    switch (action) {
      case 'autoplay':
        if (!e.repeat) setPlaying((playing) => !playing);
        break;
      case 'bookmark':
        if (!e.repeat) toggleBookmark();
        break;
      case 'left':
      case 'right': {
        const delta = action === 'right' ? 1 : -1;
        if (latest.current.s.mode === 'single')
          actions.current.step(delta * (latest.current.s.direction === 'rtl' ? -1 : 1));
        else stepChapter(delta);
        break;
      }
      case 'previousChapter':
        stepChapter(-1);
        break;
      case 'nextChapter':
        stepChapter(1);
        break;
      case 'zoomIn':
        changeZoom(latest.current.zoom + 0.05);
        break;
      case 'zoomOut':
        changeZoom(latest.current.zoom - 0.05);
        break;
      case 'resetZoom':
        changeZoom(1);
        break;
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keysHeld.current.delete(e.code);
    actions.current.pause();
  };

  return {
    keysHeld,
    onKeyDown,
    onKeyUp,
  };
}
