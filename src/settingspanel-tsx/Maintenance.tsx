import { useRef, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { useApp } from '../app-tsx';
import { Modal } from '../ImportDialogs';
import { clearLibrary, defaults, resetProgress } from '../data';
import { resetPersonalStats } from '../personalTracker';
import { clearReadingTime } from '../readingTime';
import RebuildThumbnails from './RebuildThumbnails';

function MaintenanceAction({
  label,
  description,
  className,
  success,
  run,
  destructive = false,
}: {
  label: string;
  description: string;
  className: string;
  success: string;
  run: () => void | Promise<void>;
  destructive?: boolean;
}) {
  const { notify } = useApp();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const variant = destructive ? 'btn delete' : 'btn secondary';
  const Icon = destructive ? Trash2 : RefreshCw;

  async function confirm() {
    setBusy(true);
    setFailed(false);
    try {
      await run();
      setOpen(false);
      notify(success);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="setting-row setting-row-actions">
      <div className="setting-info">
        <p className="setting-desc">{description}</p>
      </div>
      <div className="setting-control">
        <button
          type="button"
          ref={trigger}
          className={variant + ' ' + className}
          onClick={() => {
            setFailed(false);
            setOpen(true);
          }}
        >
          <Icon aria-hidden="true" /> {label}
        </button>
      </div>
      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title={label + '?'}
        description={description}
        className={'confirm-modal' + (destructive ? ' destructive-confirm' : '')}
        restoreFocusRef={trigger}
      >
        {failed && <p role="alert">Could not finish this action. Please try again.</p>}
        <div className="button-row">
          <button
            type="button"
            className="btn secondary"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className={destructive ? 'btn delete' : 'btn blue'}
            disabled={busy}
            onClick={() => void confirm()}
          >
            {busy ? 'Working…' : label}
          </button>
        </div>
      </Modal>
    </div>
  );
}

export default function Maintenance() {
  const { settings, setSettings, refresh } = useApp();
  return (
    <>
      <section>
        <h3>Maintenance</h3>
        <MaintenanceAction
          label="Restore defaults"
          className="restore-default-settings-btn"
          description="Restore Reader and UI/UX preferences. Your Stats, library, and per-manga settings stay intact."
          success="Reader and UI/UX defaults restored."
          run={() =>
            setSettings({
              ...defaults,
              shelfSort: settings.shelfSort,
              confirmDelete: settings.confirmDelete,
            })
          }
        />
        <RebuildThumbnails />
      </section>
      <section>
        <h3 className="destructive-text">Clear saved data</h3>
        <MaintenanceAction
          destructive
          label="Clear Your Stats"
          className="clear-stats-btn"
          description="Delete tracked pages, reading and app time, and chapter history on this device. Reading progress and bookmarks stay intact."
          success="Your Stats cleared."
          run={resetPersonalStats}
        />
        <MaintenanceAction
          destructive
          label="Clear reading progress"
          className="clear-progress-btn"
          description="Remove reading positions, read markers, and Last Read times for every manga. Bookmarks and Your Stats stay intact."
          success="Reading progress cleared."
          run={async () => {
            await resetProgress();
            clearReadingTime();
            await refresh();
          }}
        />
        <MaintenanceAction
          destructive
          label="Clear all manga data"
          className="clear-library-btn"
          description="Remove all titles, cover previews, bookmarks, and progress from this device. Original files and Your Stats stay intact."
          success="Manga data cleared."
          run={async () => {
            await clearLibrary();
            await refresh();
          }}
        />
      </section>
    </>
  );
}
