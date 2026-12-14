import { readProfile, useProfileValue, writeProfile } from './profilePreferences';

export const readingQueueKey = 'manga-reader:reading-queue';
const empty: string[] = [];

export function useReadingQueue() {
  return useProfileValue(readingQueueKey, empty);
}

export function toggleQueuedTitle(id: string) {
  const queue = readProfile(readingQueueKey, empty);
  saveReadingQueue(queue.includes(id) ? queue.filter((item) => item !== id) : [...queue, id]);
}

export function saveReadingQueue(queue: string[]) {
  writeProfile(readingQueueKey, queue.length ? [...new Set(queue)] : undefined);
}

export function removeQueuedTitle(id?: string) {
  saveReadingQueue(
    id === undefined ? [] : readProfile(readingQueueKey, empty).filter((item) => item !== id),
  );
}
