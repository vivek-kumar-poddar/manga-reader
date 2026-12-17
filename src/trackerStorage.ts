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

export interface ReadingDay {
  day: string;
  readingMs: number;
}

export interface ChapterVisit {
  day: string;
  at: number;
  id: string;
  title: string;
  chapterId: string;
  chapter: string;
}

export function localDay(date: Date): string {
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function offsetDay(date: Date, offset: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

interface StoredTime extends AppTime {
  generation: number;
}

const emptyTime: StoredTime = { openMs: 0, idleMs: 0, generation: 0 };
const stores = ['time', 'titles', 'pages', 'days', 'chapterHistory'];
let connection: Promise<IDBDatabase> | undefined;

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

function database() {
  connection ??= Promise.resolve().then(() => {
    const open = indexedDB.open('manga-reader-personal-tracker', 2);
    open.onupgradeneeded = (event) => {
      const db = open.result;
      if (event.oldVersion === 0) {
        db.createObjectStore('time');
        db.createObjectStore('titles', { keyPath: 'id' });
        db.createObjectStore('pages');
      }
      db.createObjectStore('days', { keyPath: 'day' });
      db.createObjectStore('chapterHistory', { keyPath: ['day', 'id', 'chapterId'] }).createIndex(
        'byTime',
        'at',
      );
    };
    open.onblocked = () => window.dispatchEvent(new Event('reader-storage-blocked'));
    return request(open).then((db) => {
      db.onversionchange = () => {
        db.close();
        connection = undefined;
      };
      return db;
    });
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

export const activityDayCount = 35;

export function readTracker() {
  return transact('readonly', async (tx) => {
    const today = new Date();
    const recent = IDBKeyRange.bound(
      localDay(offsetDay(today, 1 - activityDayCount)),
      localDay(today),
    );
    const [time, titles, days, history] = await Promise.all([
      readTime(tx),
      request<TrackedTitle[]>(tx.objectStore('titles').getAll()),
      request<ReadingDay[]>(tx.objectStore('days').getAll(recent)),
      readChapterHistory(tx),
    ]);
    return { time, titles, days, history };
  });
}

function readChapterHistory(tx: IDBTransaction): Promise<ChapterVisit[]> {
  const operation = tx.objectStore('chapterHistory').index('byTime').openCursor(null, 'prev');
  const entries: ChapterVisit[] = [];
  return new Promise((resolve, reject) => {
    operation.onerror = () => reject(operation.error);
    operation.onsuccess = () => {
      const cursor = operation.result;
      if (!cursor) {
        resolve(entries);
        return;
      }
      entries.push(cursor.value);
      if (entries.length >= 100) resolve(entries);
      else cursor.continue();
    };
  });
}

export function saveTracker(
  generation: number,
  time: AppTime,
  activity: TitleActivity[],
  dailyTime: ReadonlyMap<string, number>,
  chapterVisits: Iterable<ChapterVisit>,
) {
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
    const days = tx.objectStore('days');
    for (const [day, readingMs] of dailyTime) {
      const prior: ReadingDay | undefined = await request(days.get(day));
      await request(days.put({ day, readingMs: (prior?.readingMs ?? 0) + readingMs }));
    }
    const history = tx.objectStore('chapterHistory');
    for (const visit of chapterVisits) {
      const prior: ChapterVisit | undefined = await request(
        history.get([visit.day, visit.id, visit.chapterId]),
      );
      if (!prior || prior.at < visit.at) await request(history.put(visit));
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
    // transact waits for commit and rejects if any write aborts the reset.
    tx.objectStore('time').put(next, 'totals');
    for (const name of stores) {
      if (name !== 'time') tx.objectStore(name).clear();
    }
    return next.generation;
  });
}
