import Dropdown from '../Dropdown';
import { Modal } from '../ImportDialogs';
import type { Settings } from '../model';
import type { MangaReaderLayout } from './mangaReaderPreferences';

export function MangaReaderSettings({
  open,
  close,
  settings,
  change,
  reset,
  hasOverrides,
}: {
  open: boolean;
  close: () => void;
  settings: Settings;
  change: (patch: MangaReaderLayout) => void;
  reset: () => void;
  hasOverrides: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={close}
      title="Reading settings for this manga"
      description="The reader toolbar saves mode, fitting, width, and zoom for this title."
    >
      <div className="setting-row">
        <label className="setting-title" htmlFor="manga-reader-direction">
          Page-turn direction
        </label>
        <Dropdown
          id="manga-reader-direction"
          className="manga-reader-direction-select"
          value={settings.direction}
          onChange={(event) => change({ direction: event.target.value as Settings['direction'] })}
        >
          <option value="ltr">Left to right</option>
          <option value="rtl">Right to left</option>
        </Dropdown>
      </div>
      <div className="setting-row">
        <label className="setting-title" htmlFor="manga-reader-spread">
          Two-page spreads
        </label>
        <input
          id="manga-reader-spread"
          type="checkbox"
          checked={settings.spread}
          onChange={(event) => change({ spread: event.currentTarget.checked })}
        />
      </div>
      <div className="setting-row">
        <label className="setting-title" htmlFor="manga-reader-cover">
          Show the first page alone
        </label>
        <input
          id="manga-reader-cover"
          type="checkbox"
          checked={settings.singleCover}
          onChange={(event) => change({ singleCover: event.currentTarget.checked })}
        />
      </div>
      <div className="button-row">
        <button
          type="button"
          className="btn secondary reset-manga-reader-settings-btn"
          disabled={!hasOverrides}
          onClick={reset}
        >
          Use library defaults
        </button>
      </div>
    </Modal>
  );
}
