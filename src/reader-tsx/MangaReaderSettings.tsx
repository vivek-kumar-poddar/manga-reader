import { BookOpen, SlidersHorizontal, Play, Ellipsis } from 'lucide-react';
import { useState } from 'react';
import {
  maxWidthOptions,
  pageFittingOptions,
  readingModeOptions,
  playbackSpeedOptions,
  resumeDelayOptions,
} from '../readerOptions';
import {
  maxPlaybackSeconds,
  minPlaybackSeconds,
  parsePlaybackInput,
  selectPlaybackPreset,
} from '../playbackSettings';
import Dropdown from '../Dropdown';
import { DialogTabs, Modal } from '../ImportDialogs';
import type { Settings } from '../model';
import type { MangaReaderLayout, MangaPlayback } from './mangaReaderPreferences';

export function MangaReaderSettings({
  open,
  close,
  settings,
  change,
  reset,
  hasOverrides,
  zoom,
  onChangeZoom,
  onPlaybackChange,
  resetPlayback,
  hasPlayback,
  children,
}: {
  open: boolean;
  close: () => void;
  settings: Settings;
  change: (patch: MangaReaderLayout) => void;
  reset: () => void;
  hasOverrides: boolean;
  zoom: number;
  onChangeZoom: (value: number) => void;
  onPlaybackChange: (patch: MangaPlayback) => void;
  resetPlayback: () => void;
  hasPlayback: boolean;
  children: React.ReactNode;
}) {
  const [tab, setTab] = useState(0);
  return (
    <Modal open={open} onClose={close} title="Reading settings" className="reader-settings-modal">
      <DialogTabs
        names={['Layout', 'UI', 'Playback', 'Actions']}
        icons={[BookOpen, SlidersHorizontal, Play, Ellipsis]}
        value={tab}
        onChange={setTab}
        id="reader-settings"
        label="Reading settings"
        className="reader-settings-tabs"
      />
      <div
        id="reader-settings-panel"
        role="tabpanel"
        aria-labelledby={'reader-settings-' + tab}
        className="reader-settings-panels"
      >
        <section inert={tab !== 1}>
          <label className="setting-row">
            Page fitting
            <Dropdown
              className="fit-select"
              aria-label="Page fitting"
              title="Page fitting"
              value={settings.layout}
              onChange={(e) => {
                change({ layout: e.target.value as typeof settings.layout });
              }}
            >
              {pageFittingOptions}
            </Dropdown>
          </label>
          <label className="setting-row">
            Maximum width
            <Dropdown
              className="size-select"
              aria-label="Maximum width in pixels"
              title="Select a width to apply Max-width mode"
              value={settings.maxWidth}
              onChange={(e) => {
                change({ layout: 'max', maxWidth: Number(e.target.value) });
              }}
            >
              {maxWidthOptions}
            </Dropdown>
          </label>
          <label className="reader-zoom-row">
            <span>Zoom</span>
            <span className="reader-zoom-value">{Math.round(zoom * 100)}%</span>
            <input
              aria-label="Zoom"
              aria-valuetext={Math.round(zoom * 100) + '%'}
              type="range"
              min="50"
              max="300"
              step="5"
              value={Math.round(zoom * 100)}
              onChange={(e) => onChangeZoom(Number(e.target.value) / 100)}
            />
          </label>
        </section>
        <section inert={tab !== 0}>
          <label className="setting-row">
            Reading mode
            <Dropdown
              className="mode-select"
              aria-label="Reading mode"
              title="Reading mode"
              value={settings.mode}
              onChange={(e) => {
                change({ mode: e.target.value as typeof settings.mode });
              }}
            >
              {readingModeOptions('Scroll')}
            </Dropdown>
          </label>
          <div className="setting-row">
            <label className="setting-title" htmlFor="manga-reader-direction">
              Page-turn direction
            </label>
            <Dropdown
              id="manga-reader-direction"
              className="manga-reader-direction-select"
              value={settings.direction}
              onChange={(event) =>
                change({ direction: event.target.value as Settings['direction'] })
              }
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
              {hasOverrides ? 'Use library defaults' : 'Using library defaults'}
            </button>
          </div>
        </section>
        <section className="reader-play-settings" inert={tab !== 2}>
          <p className="subtle">Playback changes apply only to this manga.</p>
          <label>
            {settings.mode === 'continuous' ? 'Seconds per screen' : 'Seconds per page'}
            <Dropdown
              className="reader-playback-seconds-select"
              aria-label={
                settings.mode === 'continuous'
                  ? 'Seconds per screen presets'
                  : 'Seconds per page presets'
              }
              value={settings.customSeconds ? 'custom' : settings.seconds}
              onChange={(e) =>
                onPlaybackChange(selectPlaybackPreset(e.target.value, settings.seconds))
              }
            >
              {playbackSpeedOptions('s')}
            </Dropdown>
          </label>
          {settings.customSeconds && (
            <label>
              Custom interval (seconds)
              <input
                className="reader-custom-playback-seconds-input"
                aria-label={
                  settings.mode === 'continuous'
                    ? 'Custom seconds per screen'
                    : 'Custom seconds per page'
                }
                type="number"
                min={minPlaybackSeconds}
                max={maxPlaybackSeconds}
                step="0.5"
                value={settings.seconds}
                onChange={(e) =>
                  onPlaybackChange({
                    seconds: parsePlaybackInput(e.target.value),
                  })
                }
              />
            </label>
          )}
          <label>
            Chapter end
            <Dropdown
              className="reader-end-action-select"
              aria-label="Chapter end"
              value={settings.endAction}
              onChange={(e) =>
                onPlaybackChange({
                  endAction: e.target.value as typeof settings.endAction,
                  advance: e.target.value === 'next',
                })
              }
            >
              <option value="next">Next chapter</option>
              <option value="stop">Stop</option>
              <option value="replay">Replay</option>
            </Dropdown>
          </label>
          <label>
            Resume after interaction
            <Dropdown
              aria-label="Resume after interaction"
              value={settings.resumeDelay}
              onChange={(event) => onPlaybackChange({ resumeDelay: Number(event.target.value) })}
            >
              {resumeDelayOptions}
            </Dropdown>
          </label>
          <div className="button-row">
            <button
              type="button"
              className="btn secondary"
              disabled={!hasPlayback}
              onClick={resetPlayback}
            >
              {hasPlayback ? 'Use library defaults' : 'Using library defaults'}
            </button>
          </div>
        </section>
        <section className="reader-settings-actions" inert={tab !== 3}>
          {children}
        </section>
      </div>
    </Modal>
  );
}
