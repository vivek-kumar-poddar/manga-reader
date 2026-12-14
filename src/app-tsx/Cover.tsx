import { subscribeStorageSync } from '../sync';
import { observeThumbnail } from '../observeThumbnail';
import { useState, useEffect, useRef, memo } from 'react';
import { BookOpen } from 'lucide-react';
import { getCover, onMangaDelete, type Summary } from '../data';
import { ObjectUrlPool } from '../objectUrlPool';
import { desktopAPI } from '../tauriBridge';
import { useTitleEdits } from '../titleEdits';

export const MAX_COVER_URLS = 64;
export const coverUrlPool = new ObjectUrlPool(MAX_COVER_URLS);

let mountedCovers = 0;

export function clearCoverUrlPool(mangaId?: string): void {
  if (mangaId) {
    coverUrlPool.revokeMatching((k) => k === mangaId || k.startsWith(`${mangaId}:`));
  } else {
    coverUrlPool.clear();
  }
}

function acquireCoverUrl(mangaId: string, cacheKey: string, blob: Blob): string {
  const existing = coverUrlPool.get(cacheKey);
  if (existing) return existing;
  clearCoverUrlPool(mangaId);
  const objectUrl = URL.createObjectURL(blob);
  coverUrlPool.set(cacheKey, objectUrl);
  return objectUrl;
}

onMangaDelete((id?: string) => {
  clearCoverUrlPool(id);
});

export const Cover = memo(function Cover({
  m,
  size = 512,
}: {
  m: Pick<Summary, 'id'> & { updatedAt?: number };
  size?: number;
}) {
  const customCover = useTitleEdits(m.id).cover;
  const cacheKey = `${m.id}:${m.updatedAt ?? 0}:${size}`;
  const [url, setUrl] = useState<string>(() => coverUrlPool.get(cacheKey) || '');
  const [coverRefresh, setCoverRefresh] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const liveRef = useRef(true);
  const activeKeyRef = useRef(cacheKey);
  activeKeyRef.current = cacheKey;
  const unpinRef = useRef<(() => void) | null>(null);

  const releasePin = () => {
    if (unpinRef.current) {
      unpinRef.current();
      unpinRef.current = null;
    }
  };

  useEffect(() => {
    if (desktopAPI.isDesktop || url) return;

    const unsubscribe = subscribeStorageSync((data) => {
      if (data.type === 'library' && data.id === m.id) setCoverRefresh((count) => count + 1);
    });
    return unsubscribe;
  }, [m.id, url]);

  useEffect(() => {
    let live = true;
    liveRef.current = true;
    const requestKey = cacheKey;
    releasePin();

    const cached = coverUrlPool.get(cacheKey);
    if (cached) {
      unpinRef.current = coverUrlPool.retain(cacheKey);
      setUrl(cached);
      return () => {
        live = false;
        liveRef.current = false;
        releasePin();
      };
    }

    setUrl('');
    if (!host.current) {
      return () => {
        live = false;
        liveRef.current = false;
        releasePin();
      };
    }

    const unobserve = observeThumbnail(host.current, () => {
      if (desktopAPI.isDesktop && (desktopAPI.getCoverImageUrl || desktopAPI.getThumbnailUrl)) {
        if (desktopAPI.getCoverImageUrl) {
          const coverUrl = desktopAPI.getCoverImageUrl(m.id, m.updatedAt, size);
          setUrl(coverUrl);
          return;
        }
        desktopAPI.getThumbnailUrl!(m.id, size)
          .then((thumbUrl) => {
            if (!live || activeKeyRef.current !== requestKey) return;
            if (thumbUrl) {
              setUrl(thumbUrl);
              return;
            }
            loadCoverBlob();
          })
          .catch(() => {
            if (live && activeKeyRef.current === requestKey) loadCoverBlob();
          });
        return;
      }
      loadCoverBlob();

      function loadCoverBlob() {
        void getCover(m.id)
          .then((blob) => {
            if (!live || activeKeyRef.current !== requestKey || !blob) return;
            const objectUrl = acquireCoverUrl(m.id, requestKey, blob);
            releasePin();
            unpinRef.current = coverUrlPool.retain(requestKey);
            setUrl(objectUrl);
          })
          .catch(() => {});
      }
    });

    return () => {
      live = false;
      liveRef.current = false;
      releasePin();
      unobserve();
    };
  }, [cacheKey, coverRefresh, m.id, m.updatedAt, size]);

  useEffect(() => {
    mountedCovers++;
    return () => {
      mountedCovers = Math.max(0, mountedCovers - 1);
      if (mountedCovers === 0) {
        coverUrlPool.clear();
      }
    };
  }, []);

  return (
    <div ref={host} className="cover">
      {customCover ? (
        <img src={customCover} alt="" loading="lazy" decoding="async" draggable={false} />
      ) : url ? (
        <img
          src={url}
          alt=""
          onError={() => {
            if (url.includes('/cover/')) {
              const requestKey = cacheKey;
              void getCover(m.id)
                .then((blob) => {
                  if (!liveRef.current || activeKeyRef.current !== requestKey) return;
                  if (!blob) {
                    releasePin();
                    setUrl('');
                    return;
                  }
                  const objectUrl = acquireCoverUrl(m.id, requestKey, blob);
                  releasePin();
                  unpinRef.current = coverUrlPool.retain(requestKey);
                  setUrl(objectUrl);
                })
                .catch(() => {
                  if (liveRef.current && activeKeyRef.current === requestKey) {
                    releasePin();
                    setUrl('');
                  }
                });
            } else {
              releasePin();
              setUrl('');
            }
          }}
        />
      ) : (
        <BookOpen size={24} />
      )}
    </div>
  );
});
