import { ToggleSetting } from './SettingRow';
import { ServerLibrary } from '../opds/ServerLibrary';
import { errorMessage } from '../data';
import { setServerLibraryEnabled, useServerLibraryEnabled } from '../opds/preferences';
import { useApp } from '../app-tsx/AppContext';

export default function ServerTab() {
  const enabled = useServerLibraryEnabled();
  const { notify } = useApp();

  return (
    <>
      <section>
        <h3>Self-hosted libraries</h3>
        <ToggleSetting
          id="setting-server-library"
          label="Server Library"
          description="Show server options here and on Home. You can also browse the catalog from Library."
          role="switch"
          checked={enabled}
          onChange={(enabled) => {
            try {
              setServerLibraryEnabled(enabled);
            } catch (error) {
              notify(errorMessage(error));
            }
          }}
        />
      </section>
      {enabled && <ServerLibrary />}
    </>
  );
}
