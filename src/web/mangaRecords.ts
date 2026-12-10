import type { Manga, Progress, Summary } from '../model';

export function summary(manga: Manga): Summary {
  const { chapters, cover: _cover, ...metadata } = manga;
  return {
    ...metadata,
    chapterCount: chapters.length,
    chaptersRead: chapters.filter((chapter) => chapter.read).length,
    lastChapterName: chapters[manga.lastChapter]?.name || '',
    hasProgress: chapters.some((chapter) => Boolean(chapter.position)),
    indexedAt: manga.updatedAt,
    revision: manga.revision ?? 1,
  };
}

export function mangaRecords(manga: Manga, normalizeRead = false) {
  const { cover, chapters, ...metadata } = manga;
  const progress: Progress[] = chapters.map((chapter) => ({
    mangaId: manga.id,
    chapter: chapter.name,
    read: normalizeRead ? Boolean(chapter.read) : chapter.read,
    position: chapter.position,
    bookmarks: chapter.bookmarks,
  }));
  return {
    manga: {
      ...metadata,
      chapters: chapters.map(({ position: _position, bookmarks: _bookmarks, ...chapter }) => ({
        ...chapter,
        read: false,
      })),
    },
    summary: summary(manga),
    cover,
    progress,
  };
}
