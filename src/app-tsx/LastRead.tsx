import { useEffect, useState } from 'react';
import { ArrowRight, Clock3, BookOpen } from 'lucide-react';
import { getManga, type Summary } from '../data';
import { desktopAPI } from '../tauriBridge';
import { readingTime } from '../readingTime';
import { Cover } from './Cover';

async function pageInfo(id: string, index: number) {
  const chapters =
    desktopAPI.isDesktop && desktopAPI.sqliteGetMangaDetails
      ? (await desktopAPI.sqliteGetMangaDetails(id))?.chapters
      : (await getManga(id))?.chapters.map((c) => ({
          pageCount: c.pages.length,
          currentPage: c.position?.page,
        }));
  const current = chapters?.[index];
  if (!chapters || !current?.pageCount) return;
  const total = chapters.reduce((sum, c) => sum + c.pageCount, 0);
  const before = chapters.slice(0, index).reduce((sum, c) => sum + c.pageCount, 0);
  return { total, page: before + Math.min(current.pageCount, (current.currentPage ?? 0) + 1) };
}

export function LastRead({ m, onContinue }: { m: Summary; onContinue: () => void }) {
  const [fallback, setInfo] = useState<Summary['pageProgress']>();
  const info = m.pageProgress ?? fallback;
  useEffect(() => {
    if (m.pageProgress) return;
    let live = true;
    pageInfo(m.id, m.lastChapter).then(
      (value) => {
        if (live) setInfo(value);
      },
      () => {
        if (live) setInfo(undefined);
      },
    );
    return () => {
      live = false;
    };
  }, [m.id, m.lastChapter, m.updatedAt, m.revision, m.pageProgress]);
  const percent = info ? (100 * info.page) / info.total : 0;
  return (
    <section className="last-read" aria-label="Last read">
      <Cover m={m} size={512} />
      <div className="resume-copy">
        <span className="resume-label">Last read</span>
        <h2 title={m.title}>{m.title}</h2>
      </div>
      <div className="resume-meta">
        <span>
          <BookOpen />
          Chapter {m.lastChapter + 1} of {m.chapterCount}
        </span>
        <span>
          <Clock3 />
          {readingTime(m.id)}
        </span>
      </div>
      <div className="resume-meter">
        <div>
          {info ? (
            <>
              <span>
                Page {info.page.toLocaleString()} of {info.total.toLocaleString()}
              </span>
              <strong>{Math.floor(percent)}%</strong>
            </>
          ) : (
            <span>{m.lastChapterName}</span>
          )}
        </div>
        <div className="reading-progress" aria-hidden="true">
          <span style={{ width: percent + '%' }} />
        </div>
      </div>
      <button className="btn blue resume-btn" onClick={onContinue}>
        Continue Reading <ArrowRight />
      </button>
    </section>
  );
}
