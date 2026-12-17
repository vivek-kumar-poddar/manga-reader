import { BookOpen, SlidersHorizontal, Play, Ellipsis } from 'lucide-react';
import { useState } from 'react';
import {
  directionOptions,
  maxWidthOptions,
  pageFittingOptions,
  readingModeOptions,
} from '../readerOptions';
import { PlaybackControls } from '../PlaybackControls';
import Dropdown from '../Dropdown';
import { Modal } from '../Modal';
import { TabList } from '../TabList';
import type { Settings } from '../model';
import type { PlaybackPatch } from '../playbackSettings';
import type { MangaReaderLayout } from './mangaReaderPreferences';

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
  onPlaybackChange: (patch: PlaybackPatch) => void;
  resetPlayback: () => void;
  hasPlayback: boolean;
  children: React.ReactNode;
}) {
  const [tab, setTab] = useState(0);
  return (
    <Modal open={open} onClose={close} title="Reading settings" className="reader-settings-modal">
      <TabList
        names={['Layout', 'UI', 'Playback', 'Actions']}
        icons={[BookOpen, SlidersHorizontal, Play, Ellipsis]}
        value={tab}
        onChange={setTab}
        id="reader-settings"
        label="Reading settings"
        className="page-tabs reader-settings-tabs"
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
              {directionOptions}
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
          <ResetOverrides
            enabled={hasOverrides}
            onReset={reset}
            className="reset-manga-reader-settings-btn"
          />
        </section>
        <section className="reader-play-settings" inert={tab !== 2}>
          <p className="subtle">Playback changes apply only to this manga.</p>
          <PlaybackControls settings={settings} onChange={onPlaybackChange} compact />
          <ResetOverrides enabled={hasPlayback} onReset={resetPlayback} />
        </section>
        <section className="reader-settings-actions" inert={tab !== 3}>
          {children}
        </section>
      </div>
    </Modal>
  );
}

function ResetOverrides({
  enabled,
  onReset,
  className = '',
}: {
  enabled: boolean;
  onReset: () => void;
  className?: string;
}) {
  return (
    <div className="button-row">
      <button
        type="button"
        className={['btn', enabled ? 'delete' : 'secondary', className].filter(Boolean).join(' ')}
        disabled={!enabled}
        onClick={onReset}
      >
        {enabled ? 'Use library defaults' : 'Using library defaults'}
      </button>
    </div>
  );
}
