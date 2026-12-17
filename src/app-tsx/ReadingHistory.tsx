import { useId, useState } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp, BookOpen, CalendarDays } from 'lucide-react';
import { PageTabs } from './PageTabs';
import { pageRows, TableFooter, usePagination } from './TableFooter';
import {
  activityDayCount,
  localDay,
  offsetDay,
  type ChapterVisit,
  type ReadingDay,
} from '../trackerStorage';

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

const historyTabs = ['Reading', 'Recent'] as const;
const historyIcons = { Reading: CalendarDays, Recent: BookOpen };

type ActivityProps = {
  days: ReadingDay[];
  duration: (ms: number) => string;
};

export function ReadingHistory({
  days,
  history,
  duration,
}: ActivityProps & { history: ChapterVisit[] }) {
  const [tab, setTab] = useState<(typeof historyTabs)[number]>('Reading');
  return (
    <PageTabs
      inline
      tabs={historyTabs}
      icons={historyIcons}
      label="History"
      value={tab}
      onChange={setTab}
    >
      {tab === 'Reading' ? (
        <ReadingActivity days={days} duration={duration} />
      ) : (
        <RecentChapters history={history} />
      )}
    </PageTabs>
  );
}

function ReadingActivity({ days, duration }: ActivityProps) {
  const activityHeading = useId();
  const [weekly, setWeekly] = useState(false);
  const [activitySort, setActivitySort] = useState<Sort<'date' | 'readingMs'>>({
    column: 'date',
    direction: 'descending',
  });
  const weekCount = Math.floor(activityDayCount / 7);
  const dailyPages = usePagination(activityDayCount, [7, 14, activityDayCount]);
  const weeklyPages = usePagination(weekCount, [2, 4, weekCount], 4);
  const pagination = weekly ? weeklyPages : dailyPages;
  function sortActivity(next: typeof activitySort) {
    setActivitySort(next);
    dailyPages.setPage(1);
    weeklyPages.setPage(1);
  }

  const today = new Date();
  const totals = new Map(days.map(({ day, readingMs }) => [day, readingMs]));
  const monday = offsetDay(today, -((today.getDay() + 6) % 7));
  const periods = Array.from({ length: weekly ? weekCount : activityDayCount }, (_, i) => {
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

  return (
    <div className="reading-history-table-wrap">
      <div className="reading-history-heading">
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
              setSort={sortActivity}
            />
            <SortHeading
              column="readingMs"
              label="Reading time"
              sort={activitySort}
              setSort={sortActivity}
            />
          </tr>
        </thead>
        <tbody>
          {pageRows(periods, pagination).map(({ date, readingMs }) => {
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
      <TableFooter pagination={pagination} />
    </div>
  );
}

export function RecentChapters({ history }: { history: ChapterVisit[] }) {
  const chaptersHeading = useId();
  const [chapterSort, setChapterSort] = useState<Sort<'title' | 'chapter' | 'at'>>({
    column: 'at',
    direction: 'descending',
  });

  const pagination = usePagination(history.length, [5, 10, 25, 50, 100], 10);
  function sortChapters(next: typeof chapterSort) {
    setChapterSort(next);
    pagination.setPage(1);
  }

  const visits = [...history].sort((a, b) => {
    const { column, direction } = chapterSort;
    const comparison = column === 'at' ? a.at - b.at : chapterOrder.compare(a[column], b[column]);
    return (direction === 'ascending' ? comparison : -comparison) || b.at - a.at;
  });

  return (
    <div className="reading-history-table-wrap">
      <div className="reading-history-heading">
        <h2 id={chaptersHeading}>Recent chapters</h2>
      </div>
      {visits.length ? (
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
                setSort={sortChapters}
                firstDirection="ascending"
              />
              <SortHeading
                column="chapter"
                label="Chapter"
                sort={chapterSort}
                setSort={sortChapters}
                firstDirection="ascending"
              />
              <SortHeading
                column="at"
                label="Last read"
                sort={chapterSort}
                setSort={sortChapters}
              />
            </tr>
          </thead>
          <tbody>
            {pageRows(visits, pagination).map((visit) => (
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
      ) : (
        <p className="stats-note chapter-history-empty">
          Chapters appear here as you read them with tracking on.
        </p>
      )}
      {visits.length > 0 && <TableFooter pagination={pagination} />}
    </div>
  );
}
