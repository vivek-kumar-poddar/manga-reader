import { PageTitle } from './PageTitle';
import { useEffect, useState } from 'react';
import { ConfirmButton } from '../ConfirmButton';
import { BookOpen, ChartNoAxesColumnIncreasing, Clock, History, RotateCcw } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { getPersonalStats, resetPersonalStats, useTrackerEnabled } from '../personalTracker';
import { useApp } from './AppContext';
import { Cover } from './Cover';
import { PageBack } from './PageBack';
import { PageTabs } from './PageTabs';
import { ReadingHistory, RecentChapters } from './ReadingHistory';
import { WebHeader } from './WebHeader';

const tabs = ['Overview', 'By manga', 'App time', 'History'] as const;
const tabIcons = {
  Overview: ChartNoAxesColumnIncreasing,
  'By manga': BookOpen,
  'App time': Clock,
  History,
};
type TabName = (typeof tabs)[number];
const number = new Intl.NumberFormat();

function duration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds} sec`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${number.format(Math.floor(minutes / 60))} h ${minutes % 60} min`;
}

function Metrics({ items }: { items: [string, string][] }) {
  return (
    <dl className="stats-metrics">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function StatsPage() {
  const { library } = useApp();
  const [tab, setTab] = useState<TabName>('Overview');
  const [stats, setStats] = useState<Awaited<ReturnType<typeof getPersonalStats>>>();
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const snapshot = await getPersonalStats();
        if (live) {
          setStats(snapshot);
          setLoadError(false);
        }
      } catch {
        if (live) setLoadError(true);
      }
    }
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  async function reset() {
    await resetPersonalStats();
    setStats(await getPersonalStats());
    setLoadError(false);
  }

  const titles = stats?.titles ?? [];
  const totalPages = titles.reduce((sum, title) => sum + title.pages, 0);
  const totalReading = titles.reduce((sum, title) => sum + title.readingMs, 0);
  const libraryById = new Map(library.map((m) => [m.id, m]));

  return (
    <>
      <WebHeader page="stats" />
      <main className="library-main stats-page" aria-labelledby="stats-heading">
        <header className="page-heading stats-page-heading">
          <PageTitle id="stats-heading">Your Stats</PageTitle>
          <div className="header-actions stats-header-actions">
            <ConfirmButton
              title="Reset Your Stats?"
              description="This clears your tracked pages, time, and history. Your library, bookmarks, and reading progress stay intact."
              confirmLabel="Reset stats"
              pendingLabel="Resetting…"
              closeLabel="Close reset confirmation"
              error="Could not reset your stats. Please try again."
              destructive
              confirmFirst
              onConfirm={reset}
            >
              <RotateCcw aria-hidden="true" /> Reset
            </ConfirmButton>
            <PageBack />
          </div>
        </header>
        <PageTabs
          tabs={tabs}
          icons={tabIcons}
          label="Stats categories"
          value={tab}
          onChange={setTab}
        >
          {loadError ? (
            <p role="status">Could not load your stats. Retrying…</p>
          ) : !stats ? (
            <p role="status">Loading your stats…</p>
          ) : tab === 'Overview' ? (
            <>
              <Metrics
                items={[
                  ['Manga read', number.format(titles.filter((m) => m.pages > 0).length)],
                  ['Pages read', number.format(totalPages)],
                  ['Total reading time', duration(totalReading)],
                ]}
              />
              <p className="stats-note">
                Each page counts once per manga, from when tracking began.
              </p>
              <RecentChapters history={stats.history} />
            </>
          ) : tab === 'By manga' ? (
            titles.length ? (
              <ul className="stats-manga-list">
                {[...titles]
                  .sort((a, b) => b.readingMs - a.readingMs || a.title.localeCompare(b.title))
                  .map((title) => {
                    const manga = libraryById.get(title.id);
                    return (
                      <li key={title.id} className="stats-manga-row">
                        {manga && <Cover m={manga} size={128} />}
                        <div className="stats-manga-name">
                          <strong>{manga?.title ?? title.title}</strong>
                          <span>
                            {number.format(title.pages)} {title.pages === 1 ? 'page' : 'pages'}
                          </span>
                        </div>
                        <span className="stats-duration">{duration(title.readingMs)}</span>
                      </li>
                    );
                  })}
              </ul>
            ) : (
              <p className="stats-note">Open a manga to start tracking your reading.</p>
            )
          ) : tab === 'App time' ? (
            <>
              <Metrics
                items={[
                  ['Total app open time', duration(stats.time.openMs)],
                  ['Active app time', duration(stats.time.openMs - stats.time.idleMs)],
                  ['Idle app time', duration(stats.time.idleMs)],
                ]}
              />
              <p className="stats-note">
                Time is added across open app windows. Idle time includes time away from the app and
                time after five minutes without interaction.
              </p>
            </>
          ) : (
            <ReadingHistory days={stats.days} history={stats.history} duration={duration} />
          )}
        </PageTabs>
      </main>
    </>
  );
}

export default function YourStatsPage() {
  return useTrackerEnabled() ? <StatsPage /> : <Navigate to="/" replace />;
}
