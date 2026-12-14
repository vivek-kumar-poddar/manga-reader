import { useEffect, useId, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ChartNoAxesColumnIncreasing, RotateCcw, X } from 'lucide-react';
import { DialogTabs } from '../ImportDialogs';
import { getPersonalStats, resetPersonalStats } from '../personalTracker';
import { useApp } from './AppContext';
import { Cover } from './Cover';
import { ReadingHistory } from './ReadingHistory';

const tabs = ['Overview', 'By manga', 'App time', 'History'];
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

function StatsPanel() {
  const { library } = useApp();
  const id = useId();
  const [tab, setTab] = useState(0);
  const [stats, setStats] = useState<Awaited<ReturnType<typeof getPersonalStats>>>();
  const [loadError, setLoadError] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState(false);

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
    setResetting(true);
    setResetError(false);
    try {
      await resetPersonalStats();
      setStats(await getPersonalStats());
      setLoadError(false);
      setConfirm(false);
    } catch {
      setResetError(true);
    } finally {
      setResetting(false);
    }
  }

  const titles = stats?.titles ?? [];
  const totalPages = titles.reduce((sum, title) => sum + title.pages, 0);
  const totalReading = titles.reduce((sum, title) => sum + title.readingMs, 0);
  const libraryById = new Map(library.map((m) => [m.id, m]));

  return (
    <>
      <div className="modal-heading">
        <div className="dialog-heading">
          <Dialog.Title>Your Stats</Dialog.Title>
          <div className="stats-header-actions">
            <Dialog.Root
              open={confirm}
              onOpenChange={(open) => {
                if (resetting) return;
                setResetError(false);
                setConfirm(open);
              }}
            >
              <Dialog.Trigger asChild>
                <button className="btn secondary stats-reset-btn" type="button">
                  <RotateCcw size={16} aria-hidden="true" /> Reset
                </button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="dialog-overlay stats-reset-overlay" />
                <Dialog.Content className="shortcuts-modal import-modal confirm-modal destructive-confirm stats-reset-modal">
                  <div className="dialog-heading">
                    <Dialog.Title>Reset Your Stats?</Dialog.Title>
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        className="btn icon close-btn"
                        aria-label="Close reset confirmation"
                        disabled={resetting}
                      >
                        <X size={16} />
                      </button>
                    </Dialog.Close>
                  </div>
                  <Dialog.Description>
                    This clears your tracked pages, time, and history. Your library, bookmarks, and
                    reading progress stay intact.
                  </Dialog.Description>
                  {resetError && <p role="alert">Could not reset your stats. Please try again.</p>}
                  <div className="button-row">
                    <button
                      className="btn delete"
                      disabled={resetting}
                      onClick={() => void reset()}
                    >
                      {resetting ? 'Resetting…' : 'Reset stats'}
                    </button>
                    <Dialog.Close asChild>
                      <button className="btn secondary" disabled={resetting}>
                        Cancel
                      </button>
                    </Dialog.Close>
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            <Dialog.Close asChild>
              <button className="btn icon close-btn" aria-label="Close Your Stats" type="button">
                <X size={20} />
              </button>
            </Dialog.Close>
          </div>
        </div>
      </div>
      <DialogTabs
        names={tabs}
        value={tab}
        onChange={setTab}
        id={id}
        label="Stats categories"
        className="stats-tabs"
      />
      <div
        key={tab}
        className="settings-tab-body stats-tab-body"
        role="tabpanel"
        id={id + '-panel'}
        aria-labelledby={id + '-' + tab}
        tabIndex={0}
      >
        {loadError ? (
          <p role="status">Could not load your stats. Retrying…</p>
        ) : !stats ? (
          <p role="status">Loading your stats…</p>
        ) : tab === 0 ? (
          <>
            <Metrics
              items={[
                ['Manga read', number.format(titles.filter((m) => m.pages > 0).length)],
                ['Pages read', number.format(totalPages)],
                ['Total reading time', duration(totalReading)],
              ]}
            />
            <p className="stats-note">Each page counts once per manga, from when tracking began.</p>
          </>
        ) : tab === 1 ? (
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
        ) : tab === 2 ? (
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
      </div>
    </>
  );
}

export function YourStats() {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button className="btn secondary your-stats-btn" type="button">
          <ChartNoAxesColumnIncreasing size={18} aria-hidden="true" /> Your Stats
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="settings-panel tabbed-modal stats-modal"
          aria-describedby={undefined}
        >
          <StatsPanel />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
