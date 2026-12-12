interface PoolEntry {
  url: string;
  refCount: number;
  inCache: boolean;
  bytes: number;
}

function revokeUrl(url: string): void {
  try {
    URL.revokeObjectURL(url);
  } catch {}
}

export class ObjectUrlPool {
  private entries = new Map<string, PoolEntry>();
  private displacedPinned = new Map<string, PoolEntry[]>();
  private readonly maxEntries: number;
  private readonly maxBytes: number;

  constructor(maxEntries = 32, maxBytes = Infinity) {
    this.maxEntries = Math.max(1, maxEntries);
    this.maxBytes = maxBytes;
  }

  get size(): number {
    let count = 0;
    for (const entry of this.entries.values()) {
      if (entry.inCache) count++;
    }
    return count;
  }

  get totalAllocated(): number {
    let count = this.entries.size;
    for (const list of this.displacedPinned.values()) {
      count += list.length;
    }
    return count;
  }

  private removeDisplaced(key: string, entry: PoolEntry): void {
    const list = this.displacedPinned.get(key);
    if (!list) return;
    const idx = list.indexOf(entry);
    if (idx >= 0) {
      list.splice(idx, 1);
      if (list.length === 0) this.displacedPinned.delete(key);
    }
  }

  private decrementAndMaybeRevoke(key: string, entry: PoolEntry): void {
    entry.refCount = Math.max(0, entry.refCount - 1);
    if (!entry.inCache && entry.refCount <= 0) {
      if (this.entries.get(key) === entry) this.entries.delete(key);
      this.removeDisplaced(key, entry);
      revokeUrl(entry.url);
    }
  }

  get(key: string, includePinned = false): string | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (!entry.inCache) return includePinned && entry.refCount > 0 ? entry.url : undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.url;
  }

  retain(key: string): () => void {
    const entry = this.entries.get(key);
    if (!entry) return () => {};
    entry.refCount++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.decrementAndMaybeRevoke(key, entry);
    };
  }

  release(key: string): void {
    const displaced = this.displacedPinned.get(key);
    if (displaced && displaced.length > 0) {
      this.decrementAndMaybeRevoke(key, displaced[0]);
      return;
    }
    const entry = this.entries.get(key);
    if (!entry) return;
    this.decrementAndMaybeRevoke(key, entry);
  }

  private insert(key: string, url: string, bytes: number): PoolEntry {
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      if (existing.url !== url) {
        existing.inCache = false;
        if (existing.refCount <= 0) {
          revokeUrl(existing.url);
        } else {
          let list = this.displacedPinned.get(key);
          if (!list) {
            list = [];
            this.displacedPinned.set(key, list);
          }
          list.push(existing);
        }
      }
    }

    const fitsCache = bytes <= this.maxBytes;
    if (fitsCache) {
      let count = this.size;
      let totalBytes = bytes;
      for (const entry of this.entries.values()) {
        if (entry.inCache) totalBytes += entry.bytes;
      }
      for (const [oldKey, oldEntry] of this.entries.entries()) {
        if (count < this.maxEntries && totalBytes <= this.maxBytes) break;
        if (!oldEntry.inCache) continue;
        count--;
        totalBytes -= oldEntry.bytes;
        this.revoke(oldKey);
      }
    }

    const entry =
      existing?.url === url ? existing : { url, bytes, refCount: 0, inCache: fitsCache };
    entry.inCache = fitsCache;
    entry.bytes = bytes;
    this.entries.set(key, entry);
    return entry;
  }

  set(key: string, url: string, bytes = 0): void {
    const entry = this.insert(key, url, bytes);
    if (!entry.inCache) this.revoke(key);
  }

  setAndRetain(key: string, url: string, bytes: number): () => void {
    this.insert(key, url, bytes);
    return this.retain(key);
  }

  has(key: string): boolean {
    const entry = this.entries.get(key);
    return Boolean(entry && entry.inCache);
  }

  revoke(key: string): void {
    const entry = this.entries.get(key);
    if (entry) {
      entry.inCache = false;
      if (entry.refCount <= 0) {
        this.entries.delete(key);
        revokeUrl(entry.url);
      }
    }
  }

  revokeMatching(predicate: (key: string) => boolean): void {
    for (const [key, entry] of Array.from(this.entries.entries())) {
      if (!predicate(key)) continue;
      entry.inCache = false;
      if (entry.refCount <= 0) {
        this.entries.delete(key);
        revokeUrl(entry.url);
      }
    }
  }

  clear(): void {
    this.revokeMatching(() => true);
    for (const [key, list] of Array.from(this.displacedPinned.entries())) {
      for (const entry of [...list]) {
        if (entry.refCount <= 0) {
          this.removeDisplaced(key, entry);
          revokeUrl(entry.url);
        }
      }
    }
  }
}

function getAdaptivePoolSize(): number {
  if (typeof navigator === 'undefined') return 32;
  const nav = navigator as Navigator & { deviceMemory?: number; hardwareConcurrency?: number };
  const mem = nav.deviceMemory ?? 4;
  const cores = nav.hardwareConcurrency ?? 4;
  if (mem <= 2 || cores <= 2) return 12;
  if (mem <= 4 || cores <= 4) return 24;
  if (mem >= 8 && cores >= 8) return 64;
  return 40;
}

export const defaultObjectUrlPool = new ObjectUrlPool(getAdaptivePoolSize(), 128 * 1024 * 1024);

export function getObjectUrl(key: string, includePinned = false): string | undefined {
  return defaultObjectUrlPool.get(key, includePinned);
}

export function storeObjectUrl(key: string, url: string, bytes: number): () => void {
  return defaultObjectUrlPool.setAndRetain(key, url, bytes);
}

export function retainObjectUrl(key: string): () => void {
  return defaultObjectUrlPool.retain(key);
}

export function releaseObjectUrl(key: string): void {
  defaultObjectUrlPool.release(key);
}

export function clearObjectUrlPool(): void {
  defaultObjectUrlPool.clear();
}
