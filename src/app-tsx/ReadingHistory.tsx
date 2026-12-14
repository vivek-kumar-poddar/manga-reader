import { useId, useState } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp } from 'lucide-react';
import { localDay, offsetDay, type ChapterVisit, type ReadingDay } from '../trackerStorage';

const dateLabel = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const visitDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const visitTime = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const chapterOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

type SortDirection = 'ascending' | 'descending';
type Sort<Column> = { column: Column; direction: SortDirection };

function SortHeading<Column extends string>({
  column,
  label,
  sort,
  setSort,
  firstDirection = 'descending',
}: {
  column: Column;
  label: string;
  sort: Sort<Column>;
  setSort: (sort: Sort<Column>) => void;
  firstDirection?: SortDirection;
}) {
  const direction = sort.column === column ? sort.direction : undefined;
  const Icon =
    direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ArrowDownUp;

  function toggleSort() {
    if (direction === undefined) return setSort({ column, direction: firstDirection });
    setSort({ column, direction: direction === 'ascending' ? 'descending' : 'ascending' });
  }

  return (
    <th scope="col" aria-sort={direction}>
      <button type="button" className="reading-history-sort" onClick={toggleSort}>
        <span>{label}</span>
        <Icon aria-hidden="true" />
      </button>
    </th>
  );
}

export function ReadingHistory({
  days,
  history,
  duration,
}: {
  days: ReadingDay[];
  history: ChapterVisit[];
  duration: (ms: number) => string;
}) {
  const activityHeading = useId();
  const chaptersHeading = useId();
  const [weekly, setWeekly] = useState(false);
  const [activitySort, setActivitySort] = useState<Sort<'date' | 'readingMs'>>({
    column: 'date',
    direction: 'descending',
  });
  const [chapterSort, setChapterSort] = useState<Sort<'title' | 'chapter' | 'at'>>({
    column: 'at',
    direction: 'descending',
  });
  const today = new Date();
  const totals = new Map(days.map(({ day, readingMs }) => [day, readingMs]));
  const monday = offsetDay(today, -((today.getDay() + 6) % 7));
  const periods = Array.from({ length: weekly ? 4 : 7 }, (_, i) => {
    const date = weekly ? offsetDay(monday, -7 * i) : offsetDay(today, -i);
    let readingMs = 0;
    for (let offset = 0; offset < (weekly ? 7 : 1); offset++) {
      readingMs += totals.get(localDay(offsetDay(date, offset))) ?? 0;
    }
    return { date, readingMs };
  });
  const largest = Math.max(1, ...periods.map(({ readingMs }) => readingMs));
  periods.sort((a, b) => {
    const byDate = a.date.getTime() - b.date.getTime();
    const comparison = activitySort.column === 'date' ? byDate : a.readingMs - b.readingMs;
    return (activitySort.direction === 'ascending' ? comparison : -comparison) || -byDate;
  });

  const visits = [...history].sort((a, b) => {
    const { column, direction } = chapterSort;
    const comparison = column === 'at' ? a.at - b.at : chapterOrder.compare(a[column], b[column]);
    return (direction === 'ascending' ? comparison : -comparison) || b.at - a.at;
  });

  return (
    <div className="reading-history">
      <div className="reading-history-table-wrap">
        <div className="reading-history-heading reading-activity-heading">
          <h2 id={activityHeading}>Reading activity</h2>
          <div className="reading-period" role="group" aria-label="Reading activity period">
            <button
              type="button"
              className="btn reading-period-button"
              aria-pressed={!weekly}
              onClick={() => setWeekly(false)}
            >
              Daily
            </button>
            <button
              type="button"
              className="btn reading-period-button"
              aria-pressed={weekly}
              onClick={() => setWeekly(true)}
            >
              Weekly
            </button>
          </div>
        </div>
        <table
          className="reading-history-table reading-activity-table"
          aria-labelledby={activityHeading}
        >
          <thead>
            <tr>
              <SortHeading
                column="date"
                label={weekly ? 'Week of' : 'Date'}
                sort={activitySort}
                setSort={setActivitySort}
              />
              <SortHeading
                column="readingMs"
                label="Reading time"
                sort={activitySort}
                setSort={setActivitySort}
              />
            </tr>
          </thead>
          <tbody>
            {periods.map(({ date, readingMs }) => {
              const day = localDay(date);
              return (
                <tr key={day}>
                  <th scope="row">
                    <time dateTime={day}>{dateLabel.format(date)}</time>
                  </th>
                  <td>
                    <div className="reading-activity-duration">
                      <span className="reading-activity-track" aria-hidden="true">
                        <span style={{ width: `${(readingMs / largest) * 100}%` }} />
                      </span>
                      <span>{duration(readingMs)}</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="reading-history-heading chapter-history-heading">
        <h2 id={chaptersHeading}>Recent chapters</h2>
      </div>
      {visits.length ? (
        <div className="reading-history-table-wrap">
          <table
            className="reading-history-table chapter-history-table"
            aria-labelledby={chaptersHeading}
          >
            <thead>
              <tr>
                <SortHeading
                  column="title"
                  label="Manga"
                  sort={chapterSort}
                  setSort={setChapterSort}
                  firstDirection="ascending"
                />
                <SortHeading
                  column="chapter"
                  label="Chapter"
                  sort={chapterSort}
                  setSort={setChapterSort}
                  firstDirection="ascending"
                />
                <SortHeading
                  column="at"
                  label="Last read"
                  sort={chapterSort}
                  setSort={setChapterSort}
                />
              </tr>
            </thead>
            <tbody>
              {visits.map((visit) => (
                <tr key={JSON.stringify([visit.day, visit.id, visit.chapterId])}>
                  <th scope="row">{visit.title}</th>
                  <td>{visit.chapter}</td>
                  <td>
                    <time dateTime={new Date(visit.at).toISOString()}>
                      {visitDate.format(visit.at)}
                      <span>{visitTime.format(visit.at)}</span>
                    </time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="stats-note chapter-history-empty">
          Chapters appear here as you read them with tracking on.
        </p>
      )}
    </div>
  );
}
