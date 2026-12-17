export function createVisibilityObserver(rootMargin: string) {
  const listeners = new Map<Element, (visible: boolean) => void>();
  let observer: IntersectionObserver | undefined;

  function disconnectIfEmpty() {
    if (listeners.size === 0) {
      observer?.disconnect();
      observer = undefined;
    }
  }

  return function observe(element: Element, callback: (visible: boolean) => void): () => void {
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
      { rootMargin },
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
  };
}
