import type { Issue, PrepareChapterOptions } from '../importTypes';
import type { Chapter, Manga } from '../model';
import { desktopAPI } from './api';

export async function prepareNativeChapter(
  manga: Manga,
  index: number,
  chapter: Chapter,
  options: PrepareChapterOptions,
): Promise<Issue[]> {
  options.signal?.throwIfAborted();
  if (!desktopAPI.prepareChapter) {
    throw new Error('Desktop prepareChapter API is unavailable.');
  }

  const dto = await desktopAPI.prepareChapter(
    manga.id,
    index,
    (progress) => {
      options.signal?.throwIfAborted();
      options.update?.({
        phase: 'index',
        done: progress.done,
        total: progress.total,
        title: chapter.name,
      });
    },
    options.signal,
  );
  options.signal?.throwIfAborted();

  if (dto.pages.length > 0) {
    manga.chapters[index] = {
      ...chapter,
      pages: dto.pages.map(({ name, path, width, height, size, modified, dimensionsPending }) => ({
        name,
        path,
        width,
        height,
        size,
        modified,
        dimensionsPending,
      })),
    };
  }
  if (dto.updated) {
    manga.updatedAt = dto.updatedAt;
    manga.revision = dto.revision;
  }
  return dto.issues;
}
