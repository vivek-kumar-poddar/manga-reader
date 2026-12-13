import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { observeTrackedPage } from './personalTracker';
import { fileFor, errorMessage, type Manga, type Page } from './data';
import { limits, assertImageDimensions, canResizeImage } from './limits';
import { enqueueImage, reprioritizeImage, type CancelHandle } from './imageQueue';
import { getObjectUrl, storeObjectUrl, retainObjectUrl } from './objectUrlPool';
import { desktopAPI, dimensions, downscaleImage } from './tauriBridge';

const watched = new Map<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | undefined;

function observe(element: Element, callback: (visible: boolean) => void) {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) watched.get(entry.target)?.(entry.isIntersecting);
    },
    { rootMargin: '180% 0px' },
  );
  watched.set(element, callback);
  observer.observe(element);
  return () => {
    watched.delete(element);
    observer?.unobserve(element);
    if (!watched.size) {
      observer?.disconnect();
      observer = undefined;
    }
  };
}

interface PageImageProps {
  m: Manga;
  page: Page;
  index: number;
  activePage?: number;
  lowQuality: boolean;
  zoom: number;
  widthLimit: string;
  report: (message: string) => void;
  onDimensionsResolved?: (pageIndex: number, width: number, height: number) => void;
}

function PageImage({
  m,
  page,
  index,
  activePage,
  lowQuality,
  zoom,
  widthLimit,
  report,
  onDimensionsResolved,
}: PageImageProps) {
  const host = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [useBlobFallback, setUseBlobFallback] = useState(false);
  const reportRef = useRef(report);
  reportRef.current = report;

  const currentActive = activePage ?? index;
  const distance = Math.abs(index - currentActive);
  const priority = Math.max(1, 100 - distance * 10);
  const priorityRef = useRef(priority);
  priorityRef.current = priority;

  const { path: pagePath, width: pageWidth, height: pageHeight, dimensionsPending } = page;
  const {
    id: mangaId,
    updatedAt: mangaUpdatedAt,
    handle: mangaHandle,
    localPath: mangaLocalPath,
  } = m;
  const trackImage = useCallback(
    (image: HTMLImageElement | null) => {
      if (image) return observeTrackedPage(image, mangaId, pagePath);
    },
    [mangaId, pagePath],
  );

  useEffect(() => {
    if (!dimensionsPending) return;
    let live = true;
    const controller = new AbortController();
    void (async () => {
      if (desktopAPI.isDesktop && desktopAPI.getImageDimensions && mangaLocalPath) {
        try {
          const sep = mangaLocalPath.includes('\\') ? '\\' : '/';
          const cleanLocal = mangaLocalPath.replace(/[\\/]+$/, '');
          const absPath =
            cleanLocal +
            sep +
            pagePath
              .replace(/^[/\\]+/, '')
              .split('/')
              .join(sep);
          const dim = await desktopAPI.getImageDimensions(absPath);
          if (!live) return;
          if (dim && dim.width > 0 && dim.height > 0) {
            onDimensionsResolved?.(index, dim.width, dim.height);
            setRetry((r) => r + 1);
            return;
          }
        } catch {}
      }
      try {
        const file = await fileFor(m, page);
        if (!live || controller.signal.aborted) return;
        const size = await dimensions(file, controller.signal);
        if (!live || controller.signal.aborted) return;
        if (size.width > 0 && size.height > 0) {
          onDimensionsResolved?.(index, size.width, size.height);
          setRetry((r) => r + 1);
        }
      } catch {
        // Manual retry remains available if decoding fails
      }
    })();
    return () => {
      live = false;
      controller.abort();
    };
  }, [dimensionsPending, mangaLocalPath, pagePath, index, onDimensionsResolved, m, page]);

  useEffect(() => {
    const taskKey = `${mangaId}:${mangaUpdatedAt}:${pagePath}:${lowQuality ? 'low' : 'full'}`;
    reprioritizeImage(taskKey, priority);
  }, [mangaId, mangaUpdatedAt, pagePath, lowQuality, priority]);

  useEffect(() => {
    let live = true,
      wanted = false,
      cancelTask: CancelHandle | null = null,
      objectUrl = '',
      unpinTask: (() => void) | null = null;

    if (
      !useBlobFallback &&
      desktopAPI.isDesktop &&
      (desktopAPI.getPageImageUrl || desktopAPI.convertFileSrc) &&
      mangaLocalPath
    ) {
      const transform = lowQuality ? 'low' : 'full';
      const sep = mangaLocalPath.includes('\\') ? '\\' : '/';
      const cleanLocal = mangaLocalPath.replace(/[\\/]+$/, '');
      const nativeSrc = desktopAPI.getPageImageUrl
        ? desktopAPI.getPageImageUrl({
            mangaId,
            pagePath,
            version: mangaUpdatedAt,
            transform,
            localPath: cleanLocal,
          })
        : desktopAPI.convertFileSrc!(
            cleanLocal +
              sep +
              pagePath
                .replace(/^[/\\]+/, '')
                .split('/')
                .join(sep),
            'mangaimg',
          );

      const stop = host.current
        ? observe(host.current, (visible) => {
            if (!live) return;
            if (visible) {
              setUrl(nativeSrc);
              setError('');
            }
          })
        : () => {};

      return () => {
        live = false;
        stop();
      };
    }

    const release = () => {
      if (cancelTask) {
        cancelTask();
        cancelTask = null;
      }
      if (unpinTask) {
        unpinTask();
        unpinTask = null;
      }
      objectUrl = '';
      if (live) setUrl('');
    };

    const load = () => {
      if (objectUrl || !wanted) return;
      const taskKey = `${mangaId}:${mangaUpdatedAt}:${pagePath}:${lowQuality ? 'low' : 'full'}`;

      const cached = getObjectUrl(taskKey);
      if (cached) {
        if (unpinTask) unpinTask();
        unpinTask = retainObjectUrl(taskKey);
        objectUrl = cached;
        setUrl(cached);
        setError('');
        return;
      }

      const cancel = enqueueImage({
        key: taskKey,
        priority: priorityRef.current,
        run: async (signal) => {
          try {
            if (!live || !wanted || signal.aborted) return;
            assertImageDimensions(pageWidth, pageHeight);

            const isLowQualityNeeded =
              lowQuality &&
              typeof matchMedia === 'function' &&
              matchMedia('(max-width:700px)').matches &&
              pageWidth > 1000 &&
              canResizeImage(pageWidth, pageHeight);

            if (
              isLowQualityNeeded &&
              desktopAPI.isDesktop &&
              desktopAPI.generateImageVariant &&
              m.localPath
            ) {
              try {
                const targetHeight = Math.max(1, Math.round((pageHeight * 1000) / pageWidth));
                const sep = m.localPath.includes('\\') ? '\\' : '/';
                const absPath =
                  m.localPath.replace(/[/\\]+$/, '') +
                  sep +
                  page.path
                    .replace(/^[/\\]+/, '')
                    .split('/')
                    .join(sep);
                const variantRes = await desktopAPI.generateImageVariant(
                  absPath,
                  1000,
                  targetHeight,
                );
                if (variantRes?.url) {
                  if (live && wanted && !signal.aborted) {
                    setUrl(variantRes.url);
                    setError('');
                  }
                  return;
                }
              } catch {}
            }

            let blob: Blob = await fileFor(m, page);
            if (!live || !wanted || signal.aborted) return;

            if (isLowQualityNeeded) {
              const targetHeight = Math.max(1, Math.round((pageHeight * 1000) / pageWidth));
              try {
                blob = await downscaleImage(blob, 1000, targetHeight, signal);
              } catch {}
            }

            if (live && wanted && !signal.aborted) {
              objectUrl = URL.createObjectURL(blob);
              if (unpinTask) unpinTask();
              unpinTask = storeObjectUrl(taskKey, objectUrl, blob.size);
              setUrl(objectUrl);
              setError('');
            }
          } catch (e) {
            if (live && wanted && !signal.aborted) {
              const message = errorMessage(e);
              setError(message);
              reportRef.current(message);
            }
          }
        },
        onComplete: () => {
          if (!live || !wanted) return;
          const cached = getObjectUrl(taskKey, true);
          if (cached && cached !== objectUrl) {
            if (unpinTask) unpinTask();
            unpinTask = retainObjectUrl(taskKey);
            objectUrl = cached;
            setUrl(cached);
            setError('');
          }
        },
        onError: (err) => {
          if (!live || !wanted) return;
          const message = errorMessage(err);
          setError(message);
          reportRef.current(message);
        },
      });

      if (!cancel) {
        const message = `Image queue is full (${limits.queuedJobs} waiting). Retry this page shortly.`;
        setError(message);
        reportRef.current(message);
        return;
      }
      cancelTask = cancel;
    };

    const stop = host.current
      ? observe(host.current, (v) => {
          wanted = v;
          if (v) load();
          else release();
        })
      : () => {};

    return () => {
      live = false;
      stop();
      release();
    };
  }, [
    mangaId,
    mangaUpdatedAt,
    mangaHandle,
    mangaLocalPath,
    pagePath,
    pageWidth,
    pageHeight,
    page.modified,
    Boolean(dimensionsPending),
    lowQuality,
    retry,
    useBlobFallback,
  ]);

  const ratio = pageWidth && pageHeight ? pageWidth / pageHeight : 0.75;
  const nativeWidth = `${(pageWidth || 800) * zoom}px`;
  const viewportHeightWidth = `calc((100dvh - var(--desktop-titlebar-height, 0px)) * ${ratio * zoom})`;
  const width =
    widthLimit === 'spread'
      ? `min(${50 * zoom}vw, ${viewportHeightWidth})`
      : `min(${widthLimit === 'height' ? viewportHeightWidth : widthLimit}, ${nativeWidth})`;

  return (
    <div
      ref={host}
      data-page={index}
      className="reader-page"
      style={{
        aspectRatio: pageWidth && pageHeight ? `${pageWidth}/${pageHeight}` : '3/4',
        width,
      }}
    >
      {error ? (
        <button
          className="btn page-retry"
          onClick={() => {
            setError('');
            setUseBlobFallback(false);
            setRetry((x) => x + 1);
          }}
        >
          Page {index + 1}: {error} Tap to retry.
        </button>
      ) : url ? (
        <img
          ref={trackImage}
          src={url}
          alt={`Page ${index + 1}: ${page.name}`}
          draggable={false}
          onLoad={(e) => {
            if (page.dimensionsPending || !page.width || !page.height) {
              const nw = e.currentTarget.naturalWidth;
              const nh = e.currentTarget.naturalHeight;
              if (nw > 0 && nh > 0) {
                onDimensionsResolved?.(index, nw, nh);
              }
            }
          }}
          onError={() => {
            if (!useBlobFallback && desktopAPI.isDesktop && mangaLocalPath) {
              setUseBlobFallback(true);
              return;
            }
            const message = `Page ${index + 1} (${page.name}): This browser could not decode the image. It may be damaged, unsupported, or too large for this device. Try another browser or a smaller copy of this image.`;
            setError(message);
            reportRef.current(message);
          }}
        />
      ) : (
        <span className="page-number-placeholder">{index + 1}</span>
      )}
    </div>
  );
}

function arePropsEqual(prev: PageImageProps, next: PageImageProps): boolean {
  const prevDist = Math.min(10, Math.abs(prev.index - (prev.activePage ?? prev.index)));
  const nextDist = Math.min(10, Math.abs(next.index - (next.activePage ?? next.index)));

  return (
    prev.index === next.index &&
    prevDist === nextDist &&
    prev.lowQuality === next.lowQuality &&
    prev.zoom === next.zoom &&
    prev.widthLimit === next.widthLimit &&
    prev.m.id === next.m.id &&
    prev.m.updatedAt === next.m.updatedAt &&
    prev.m.handle === next.m.handle &&
    prev.m.localPath === next.m.localPath &&
    prev.page.path === next.page.path &&
    prev.page.width === next.page.width &&
    prev.page.height === next.page.height &&
    prev.page.name === next.page.name &&
    prev.page.modified === next.page.modified &&
    Boolean(prev.page.dimensionsPending) === Boolean(next.page.dimensionsPending)
  );
}

export default memo(PageImage, arePropsEqual);
