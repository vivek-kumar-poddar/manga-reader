import { DropdownSetting, ToggleSetting } from './SettingRow';
import { useSettings } from './useSettings';
import type { Settings } from '../data';

const SCALE_OPTIONS = [0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0];

export default function AppearanceTab() {
  const { settings: s, update } = useSettings();
  const currentScale =
    typeof s.fontSizeScale === 'number' && Number.isFinite(s.fontSizeScale)
      ? Math.round(s.fontSizeScale * 10) / 10
      : typeof s.fontSizeUi === 'number' && Number.isFinite(s.fontSizeUi)
        ? Math.round((s.fontSizeUi / 15) * 10) / 10
        : 1.0;

  const handleScaleChange = (scale: number) => {
    update({
      fontSizeScale: scale,
      fontSizeUi: Math.round(15 * scale),
      fontSizeButton: Math.round(14 * scale),
      fontSizeTitle: Math.round(28 * scale),
    });
  };

  return (
    <>
      <section>
        <h3>Appearance</h3>
        <DropdownSetting
          id="setting-theme"
          label="Theme"
          className="theme-select"
          value={s.theme}
          onChange={(e) => update({ theme: e.target.value as Settings['theme'] })}
        >
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </DropdownSetting>
        <DropdownSetting
          id="setting-font-scale"
          label="Text &amp; UI font scaling"
          description="Scales text, headings, and controls together (80%–200%)."
          className="font-scale-select"
          aria-label="Text and UI font scaling"
          value={currentScale}
          onChange={(e) => handleScaleChange(Number(e.target.value))}
        >
          {SCALE_OPTIONS.map((scale) => (
            <option key={scale} value={scale}>
              {Math.round(scale * 100)}% ({scale.toFixed(1)}x)
              {scale === 1.0 ? ' (Default)' : ''}
            </option>
          ))}
          {!SCALE_OPTIONS.some((opt) => Math.abs(opt - currentScale) < 0.01) && (
            <option value={currentScale}>
              {Math.round(currentScale * 100)}% ({currentScale.toFixed(1)}x)
            </option>
          )}
        </DropdownSetting>
        <ToggleSetting
          id="setting-auto-hide"
          label="Auto-hide reader bars"
          description="Hide reader controls while reading. Hover or tap screen edges to reveal."
          className="auto-hide-bars-toggle"
          checked={s.autoHideBars}
          onChange={(enabled) => update({ autoHideBars: enabled })}
        />
        <ToggleSetting
          id="setting-reduced-motion"
          label="Reduce interface motion"
          description="Minimizes UI animations while keeping manual auto-scroll available."
          className="reduced-motion-toggle"
          checked={s.reduced}
          onChange={(enabled) => update({ reduced: enabled })}
        />
      </section>
      <section>
        <h3>Image performance</h3>
        <ToggleSetting
          id="setting-low-quality"
          label="Lower image resolution on mobile"
          description="Downscales large pages to 1,000px wide on narrow screens. Originals are never modified."
          className="low-quality-image-toggle"
          checked={s.lowQuality}
          onChange={(enabled) => update({ lowQuality: enabled })}
        />
      </section>
    </>
  );
}
