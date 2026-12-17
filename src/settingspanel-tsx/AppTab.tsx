import { ToggleSetting } from './SettingRow';
import { useSettings } from './useSettings';
import { setTrackerEnabled, useTrackerEnabled } from '../personalTracker';
import StorageSettings from './StorageSettings';
import Maintenance from './Maintenance';

export default function AppTab() {
  const { settings, update } = useSettings();
  const trackerEnabled = useTrackerEnabled();
  return (
    <>
      <section>
        <h3>Personal tracking</h3>
        <ToggleSetting
          id="setting-personal-tracker"
          label="Enable Your Stats"
          description="Track pages and time on this device. Turning this off hides Your Stats and pauses tracking."
          checked={trackerEnabled}
          onChange={setTrackerEnabled}
        />
      </section>
      <section>
        <h3>Safety</h3>
        <ToggleSetting
          id="setting-confirm-delete"
          label="Confirm before deleting"
          description="Ask for confirmation before deleting titles or bookmarks."
          className="confirm-delete-toggle"
          checked={Boolean(settings.confirmDelete)}
          onChange={(enabled) => update({ confirmDelete: enabled })}
        />
      </section>
      <StorageSettings />
      <Maintenance />
    </>
  );
}
