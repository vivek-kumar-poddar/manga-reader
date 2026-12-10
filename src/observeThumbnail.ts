const listeners = new Map<Element, () => void>();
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

  observer ??= new IntersectionObserver(
    (entries, source) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const listener = listeners.get(entry.target);
        if (!listener) continue;
        listeners.delete(entry.target);
        source.unobserve(entry.target);
        listener();
      }
      disconnectIfEmpty();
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
