import type { ReactNode } from 'react';
import Dropdown from './Dropdown';
import type { Settings } from './model';
import {
  type PlaybackPatch,
  maxPlaybackSeconds,
  minPlaybackSeconds,
  parsePlaybackInput,
  selectPlaybackPreset,
} from './playbackSettings';
import { playbackSpeedOptions, resumeDelayOptions } from './readerOptions';
import { SettingRow } from './settingspanel-tsx/SettingRow';

function PlaybackField({
  id,
  label,
  description,
  children,
}: {
  id?: string;
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return id ? (
    <SettingRow id={id} label={label} description={description}>
      {children}
    </SettingRow>
  ) : (
    <label>
      {label}
      {children}
    </label>
  );
}

export function PlaybackControls({
  settings,
  onChange,
  compact = false,
}: {
  settings: Settings;
  onChange: (patch: PlaybackPatch) => void;
  compact?: boolean;
}) {
  const continuous = settings.mode === 'continuous';
  const speed = continuous ? 'Seconds per screen' : 'Seconds per page';
  const end = compact ? 'Chapter end' : 'At the end of playback';
  const id = (name: string) => (compact ? undefined : 'setting-' + name);
  return (
    <>
      <PlaybackField
        id={id('seconds')}
        label={speed}
        description={
          continuous
            ? 'Scrolls one screen height per interval. Higher is slower.'
            : 'Advances to the next page or spread after each interval.'
        }
      >
        <Dropdown
          id={id('seconds')}
          className={compact ? 'reader-playback-seconds-select' : 'playback-seconds-select'}
          aria-label={compact ? speed + ' presets' : speed}
          value={settings.customSeconds ? 'custom' : settings.seconds}
          onChange={(e) => onChange(selectPlaybackPreset(e.target.value, settings.seconds))}
        >
          {playbackSpeedOptions(compact ? 's' : ' seconds')}
        </Dropdown>
      </PlaybackField>
      {settings.customSeconds && (
        <PlaybackField
          id={id('custom-seconds')}
          label={compact ? 'Custom interval (seconds)' : 'Custom seconds'}
        >
          <input
            id={id('custom-seconds')}
            className={
              compact ? 'reader-custom-playback-seconds-input' : 'custom-playback-seconds-input'
            }
            aria-label={continuous ? 'Custom seconds per screen' : 'Custom seconds per page'}
            type="number"
            min={minPlaybackSeconds}
            max={maxPlaybackSeconds}
            step="0.5"
            value={settings.seconds}
            onChange={(e) => onChange({ seconds: parsePlaybackInput(e.target.value) })}
          />
        </PlaybackField>
      )}
      <PlaybackField id={id('end-action')} label={end}>
        <Dropdown
          id={id('end-action')}
          className={compact ? 'reader-end-action-select' : 'playback-end-action-select'}
          aria-label={end}
          value={settings.endAction}
          onChange={(e) =>
            onChange({
              endAction: e.target.value as Settings['endAction'],
              advance: e.target.value === 'next',
            })
          }
        >
          <option value="next">Next chapter</option>
          <option value="stop">Stop</option>
          <option value="replay">{compact ? 'Replay' : 'Replay chapter'}</option>
        </Dropdown>
      </PlaybackField>
      <PlaybackField
        id={id('resume-delay')}
        label="Resume after interaction"
        description="Pauses on input and resumes after this delay."
      >
        <Dropdown
          id={id('resume-delay')}
          className={compact ? undefined : 'playback-resume-delay-select'}
          aria-label="Resume after interaction"
          value={settings.resumeDelay}
          onChange={(e) => onChange({ resumeDelay: Number(e.target.value) })}
        >
          {resumeDelayOptions}
        </Dropdown>
      </PlaybackField>
    </>
  );
}
