import {
  clearTitleProfile,
  readProfile,
  useProfileValue,
  writeProfile,
} from './profilePreferences';
import type { Chapter } from './model';

export const titleEditsPrefix = 'manga-reader:title-edits:';
type ChapterIdentity = Pick<Chapter, 'name' | 'id'>;
export type TitleEdits = {
  title?: string;
  cover?: string;
  names?: Record<string, string>;
  order?: string[];
};
const emptyEdits: TitleEdits = {};

export const chapterKey = (chapter: ChapterIdentity) => chapter.id ?? chapter.name;

export function readTitleEdits(id: string) {
  return readProfile<TitleEdits>(titleEditsPrefix + id, {});
}

export function useTitleEdits(id: string) {
  return useProfileValue(titleEditsPrefix + id, emptyEdits);
}

export function saveTitleEdits(id: string, edits: TitleEdits) {
  writeProfile(titleEditsPrefix + id, edits);
}

export function clearTitleEdits(id?: string) {
  clearTitleProfile(titleEditsPrefix, id);
}

export function chapterLabel(chapter: ChapterIdentity, edits: TitleEdits) {
  const key = chapterKey(chapter);
  return edits.names && Object.hasOwn(edits.names, key) ? edits.names[key] : chapter.name;
}

export function orderedChapterIndices(chapters: readonly ChapterIdentity[], edits: TitleEdits) {
  const ranks = new Map(edits.order?.map((key, index) => [key, index]));
  return chapters
    .map((_, index) => index)
    .sort(
      (a, b) =>
        (ranks.get(chapterKey(chapters[a])) ?? ranks.size) -
        (ranks.get(chapterKey(chapters[b])) ?? ranks.size),
    );
}
