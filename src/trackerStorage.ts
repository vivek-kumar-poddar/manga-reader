export interface AppTime {
  openMs: number;
  idleMs: number;
}

export interface TrackedTitle {
  id: string;
  title: string;
  readingMs: number;
  pages: number;
}

export interface TitleActivity extends Omit<TrackedTitle, 'pages'> {
  paths: Set<string>;
}

interface StoredTime extends AppTime {
  generation: number;
}

const emptyTime: StoredTime = { openMs: 0, idleMs: 0, generation: 0 };
const stores = ['time', 'titles', 'pages'];
let connection: Promise<IDBDatabase> | undefined;

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

function database() {
  connection ??= Promise.resolve().then(() => {
    const open = indexedDB.open('manga-reader-personal-tracker', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('time');
      open.result.createObjectStore('titles', { keyPath: 'id' });
      open.result.createObjectStore('pages');
    };
    return request(open);
  });
  void connection.catch(() => (connection = undefined));
  return connection;
}

async function transact<T>(
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const tx = (await database()).transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  const resultPromise = run(tx).catch((error: unknown) => {
    try {
      tx.abort();
    } catch {
      // A failed IndexedDB request may have already aborted the transaction.
    }
    throw error;
  });
  const [result] = await Promise.all([resultPromise, done]);
  return result;
}

async function readTime(tx: IDBTransaction): Promise<StoredTime> {
  return (await request(tx.objectStore('time').get('totals'))) ?? emptyTime;
}

export function trackerGeneration() {
  return transact('readonly', async (tx) => (await readTime(tx)).generation);
}

export function readTracker() {
  return transact('readonly', async (tx) => {
    const [time, titles] = await Promise.all([
      readTime(tx),
      request<TrackedTitle[]>(tx.objectStore('titles').getAll()),
    ]);
    return { time, titles };
  });
}

export function saveTracker(generation: number, time: AppTime, activity: TitleActivity[]) {
  return transact('readwrite', async (tx) => {
    const current = await readTime(tx);
    if (generation !== current.generation) return current.generation;

    const titles = tx.objectStore('titles');
    const pages = tx.objectStore('pages');
    for (const { id, title, readingMs, paths } of activity) {
      const prior: TrackedTitle | undefined = await request(titles.get(id));
      const additions = await Promise.all(
        Array.from(paths, async (path) => {
          const key = [id, path];
          if ((await request(pages.getKey(key))) !== undefined) return 0;
          await request(pages.put(1, key));
          return 1;
        }),
      );
      await request(
        titles.put({
          id,
          title,
          readingMs: (prior?.readingMs ?? 0) + readingMs,
          pages: (prior?.pages ?? 0) + additions.reduce<number>((sum, count) => sum + count, 0),
        } satisfies TrackedTitle),
      );
    }
    await request(
      tx.objectStore('time').put(
        {
          generation,
          openMs: current.openMs + time.openMs,
          idleMs: current.idleMs + time.idleMs,
        },
        'totals',
      ),
    );
    return generation;
  });
}

export function clearTracker() {
  return transact('readwrite', async (tx) => {
    const { generation } = await readTime(tx);
    const next = { ...emptyTime, generation: generation + 1 };
    await Promise.all([
      request(tx.objectStore('time').put(next, 'totals')),
      request(tx.objectStore('titles').clear()),
      request(tx.objectStore('pages').clear()),
    ]);
    return next.generation;
  });
}
