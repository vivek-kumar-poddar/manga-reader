import { naturalOrder } from './ordering';
import type { Manga } from '../../model';

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const lexical = new Intl.Collator(undefined, { sensitivity: 'base' });

export interface IndexPlan {
  chapters: { name: string; paths: string[] }[];
  coverPath?: string;
}

export interface PlanRequest {
  paths: string[];
  sort: Manga['sort'];
}

export type PlanResponse = { plan: IndexPlan } | { error: string };

type Checkpoint = () => Promise<void> | undefined;
const SORT_RUN = 256;

async function sortItems<T>(
  items: T[],
  compare: (left: T, right: T) => number,
  checkpoint?: Checkpoint,
): Promise<T[]> {
  if (!checkpoint || items.length <= SORT_RUN) return items.sort(compare);

  for (let start = 0; start < items.length; start += SORT_RUN) {
    const pause = checkpoint();
    if (pause) await pause;
    const run = items.slice(start, start + SORT_RUN).sort(compare);
    for (let i = 0; i < run.length; i++) items[start + i] = run[i];
  }
  let source = items;
  let target = new Array<T>(items.length);
  for (let width = SORT_RUN; width < items.length; width *= 2) {
    for (let start = 0; start < items.length; start += 2 * width) {
      const middle = Math.min(start + width, items.length);
      const end = Math.min(start + 2 * width, items.length);
      let left = start;
      let right = middle;
      for (let i = start; i < end; i++) {
        if (i % SORT_RUN === 0) {
          const pause = checkpoint();
          if (pause) await pause;
        }
        if (right === end || (left < middle && compare(source[left], source[right]) <= 0)) {
          target[i] = source[left++];
        } else {
          target[i] = source[right++];
        }
      }
    }
    [source, target] = [target, source];
  }
  return source;
}

export async function buildIndexPlan(
  { paths, sort }: PlanRequest,
  checkpoint?: Checkpoint,
): Promise<IndexPlan> {
  const byChapter = new Map<string, string[]>();
  let coverPath: string | undefined;
  for (let index = 0; index < paths.length; index++) {
    if (checkpoint && index % SORT_RUN === 0) {
      const pause = checkpoint();
      if (pause) await pause;
    }
    const path = paths[index];
    const parts = path.split('/');
    const rootPage = parts.length === 1;
    if (rootPage && /^(thumbnail|cover)\./i.test(path)) {
      if (coverPath === undefined || natural.compare(path, coverPath) < 0) coverPath = path;
      if (paths.length > 1) continue;
    }
    const name = rootPage ? 'Root pages' : parts.slice(0, -1).join(' / ');
    const chapter = byChapter.get(name);
    if (chapter) chapter.push(path);
    else byChapter.set(name, [path]);
  }
  const compare =
    sort === 'name'
      ? lexical.compare
      : sort === 'reverse'
        ? (left: string, right: string) => naturalOrder(right, left)
        : naturalOrder;
  const comparePages = (left: string, right: string) =>
    compare(left.slice(left.lastIndexOf('/') + 1), right.slice(right.lastIndexOf('/') + 1));
  const chapters: IndexPlan['chapters'] = [];
  for (const [name, paths] of byChapter) {
    const pause = checkpoint?.();
    if (pause) await pause;
    chapters.push({ name, paths: await sortItems(paths, comparePages, checkpoint) });
  }
  return {
    chapters: await sortItems(
      chapters,
      (left, right) => compare(left.name, right.name),
      checkpoint,
    ),
    coverPath,
  };
}
