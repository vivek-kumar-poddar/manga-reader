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
        <div className="setting-row">
          <div className="setting-info">
            <label htmlFor="setting-server-library" className="setting-title">
              Server Library
            </label>
            <p className="setting-desc" id="server-library-description">
              Show server options here and on Home. You can also browse the catalog from Library.
            </p>
          </div>
          <div className="setting-control">
            <input
              id="setting-server-library"
              type="checkbox"
              role="switch"
              aria-describedby="server-library-description"
              checked={enabled}
              onChange={(event) => {
                try {
                  setServerLibraryEnabled(event.target.checked);
                } catch (error) {
                  notify(errorMessage(error));
                }
              }}
            />
          </div>
        </div>
      </section>
      {enabled && <ServerLibrary />}
    </>
  );
}
