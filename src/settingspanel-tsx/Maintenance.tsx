import { RefreshCw, Trash2 } from 'lucide-react';
import { useApp } from '../app-tsx';
import { ConfirmButton } from '../ConfirmButton';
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
  icon: Icon = Trash2,
}: {
  label: string;
  description: string;
  className: string;
  success: string;
  run: () => void | Promise<void>;
  icon?: typeof Trash2;
}) {
  const { notify } = useApp();

  return (
    <div className="setting-row setting-row-actions">
      <div className="setting-info">
        <p className="setting-desc">{description}</p>
      </div>
      <div className="setting-control">
        <ConfirmButton
          className={className}
          title={label + '?'}
          description={description}
          destructive
          confirmLabel={label}
          onConfirm={async () => {
            await run();
            notify(success);
          }}
        >
          <Icon aria-hidden="true" /> {label}
        </ConfirmButton>
      </div>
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
          icon={RefreshCw}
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
          label="Clear Your Stats"
          className="clear-stats-btn"
          description="Delete tracked pages, reading and app time, and chapter history on this device. Reading progress and bookmarks stay intact."
          success="Your Stats cleared."
          run={resetPersonalStats}
        />
        <MaintenanceAction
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
