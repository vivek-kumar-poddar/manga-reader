const listeners = new Map<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | undefined;

function disconnectIfEmpty() {
  if (listeners.size === 0) {
    observer?.disconnect();
    observer = undefined;
  }
}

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

export function observeThumbnailVisibility(
  element: Element,
  callback: (visible: boolean) => void,
): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    callback(true);
    return () => {};
  }
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        listeners.get(entry.target)?.(entry.isIntersecting);
      }
    },
    { rootMargin: '100px 0px' },
  );

  const source = observer;
  listeners.set(element, callback);
  source.observe(element);

  return () => {
    if (listeners.get(element) !== callback) return;
    listeners.delete(element);
    source.unobserve(element);
    disconnectIfEmpty();
  };
}
