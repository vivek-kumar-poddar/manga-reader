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

export function buildIndexPlan({ paths, sort }: PlanRequest): IndexPlan {
  const byChapter = new Map<string, string[]>();
  let coverPath: string | undefined;
  for (const path of paths) {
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
  const chapters = Array.from(byChapter, ([name, paths]) => ({
    name,
    paths: paths.sort((left, right) =>
      compare(left.slice(left.lastIndexOf('/') + 1), right.slice(right.lastIndexOf('/') + 1)),
    ),
  }));
  chapters.sort((left, right) => compare(left.name, right.name));
  return { chapters, coverPath };
}
