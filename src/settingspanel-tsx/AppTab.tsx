import { useApp } from '../app-tsx';
import { setTrackerEnabled, useTrackerEnabled } from '../personalTracker';
import StorageSettings from './StorageSettings';
import Maintenance from './Maintenance';

export default function AppTab() {
  const { settings, setSettings } = useApp();
  const trackerEnabled = useTrackerEnabled();
  return (
    <>
      <section>
        <h3>Personal tracking</h3>
        <div className="setting-row">
          <div className="setting-info">
            <label className="setting-title" htmlFor="setting-personal-tracker">
              Enable Your Stats
            </label>
            <p className="setting-desc" id="personal-tracker-description">
              Track pages and time on this device. Turning this off hides Your Stats and pauses
              tracking.
            </p>
          </div>
          <div className="setting-control">
            <input
              id="setting-personal-tracker"
              type="checkbox"
              aria-describedby="personal-tracker-description"
              checked={trackerEnabled}
              onChange={(e) => setTrackerEnabled(e.target.checked)}
            />
          </div>
        </div>
      </section>
      <section>
        <h3>Safety</h3>
        <div className="setting-row">
          <div className="setting-info">
            <label htmlFor="setting-confirm-delete" className="setting-title">
              Confirm before deleting
            </label>
            <p className="subtle setting-desc">
              Ask for confirmation before deleting titles or bookmarks.
            </p>
          </div>
          <div className="setting-control">
            <input
              className="confirm-delete-toggle"
              id="setting-confirm-delete"
              type="checkbox"
              checked={Boolean(settings.confirmDelete)}
              onChange={(e) => setSettings({ ...settings, confirmDelete: e.target.checked })}
            />
          </div>
        </div>
      </section>
      <StorageSettings />
      <Maintenance />
    </>
  );
}
