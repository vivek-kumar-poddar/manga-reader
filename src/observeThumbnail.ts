import { createVisibilityObserver } from './observeVisibility';

export const observeThumbnailVisibility = createVisibilityObserver('100px 0px');

export function observeThumbnail(element: Element, callback: () => void): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    callback();
    return () => {};
  }
  const stop = observeThumbnailVisibility(element, (visible) => {
    if (!visible) return;
    stop();
    callback();
  });
  return stop;
}
