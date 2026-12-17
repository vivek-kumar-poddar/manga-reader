import { DropdownSetting, ToggleSetting } from './SettingRow';
import { useSettings } from './useSettings';
import { PlaybackControls } from '../PlaybackControls';
import {
  directionOptions,
  maxWidthOptions,
  pageFittingOptions,
  readingModeOptions,
} from '../readerOptions';
import type { Settings } from '../data';

export default function ReaderTab() {
  const { settings: s, update } = useSettings();
  return (
    <>
      <section>
        <h3>Reader defaults</h3>
        <p className="subtle">
          Set the layout and autoplay defaults for your library. Change them in Reading settings to
          override them for one manga.
        </p>
        <DropdownSetting
          id="setting-reading-mode"
          label="Reading mode"
          className="reading-mode-select"
          value={s.mode}
          onChange={(e) => update({ mode: e.target.value as Settings['mode'] })}
        >
          {readingModeOptions('Continuous scroll')}
        </DropdownSetting>
        <DropdownSetting
          id="setting-page-fitting"
          label="Page fitting"
          className="page-fitting-select"
          value={s.layout}
          onChange={(e) => update({ layout: e.target.value as Settings['layout'] })}
        >
          {pageFittingOptions}
        </DropdownSetting>
        <DropdownSetting
          id="setting-max-width"
          label="Maximum width"
          description="Applies to Max-width fitting."
          className="max-page-width-select"
          value={s.maxWidth}
          onChange={(e) => update({ maxWidth: Number(e.target.value) })}
        >
          {maxWidthOptions}
        </DropdownSetting>
        <DropdownSetting
          id="setting-direction"
          label="Page-turn direction"
          className="page-direction-select"
          value={s.direction}
          onChange={(e) => update({ direction: e.target.value as Settings['direction'] })}
        >
          {directionOptions}
        </DropdownSetting>
        <ToggleSetting
          id="setting-spread"
          label="Two-page spreads on wide screens"
          description="Applies in single-page mode at widths of 700px and up. Landscape pages stay single."
          className="two-page-spread-toggle"
          checked={s.spread}
          onChange={(enabled) => update({ spread: enabled })}
        />
        <ToggleSetting
          id="setting-single-cover"
          label="Show the first page alone"
          className="single-cover-toggle"
          checked={s.singleCover}
          onChange={(enabled) => update({ singleCover: enabled })}
        />
      </section>
      <section>
        <h3>Autoplay</h3>
        <PlaybackControls settings={s} onChange={update} />
      </section>
    </>
  );
}
