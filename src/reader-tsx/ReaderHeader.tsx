import { maxWidthOptions, pageFittingOptions, readingModeOptions } from '../readerOptions';
import { desktopAPI } from '../tauriBridge';
import { Keyboard, Settings, SlidersHorizontal } from 'lucide-react';
import { Breadcrumbs } from '../app-tsx/Breadcrumbs';
import Dropdown from '../Dropdown';
import { IconButton, ThemeButton } from '../app-tsx';
import type { Manga, Settings as AppSettings } from '../data';
import type { MangaReaderLayout } from './mangaReaderPreferences';

export interface ReaderHeaderProps {
  manga: Manga;
  visible: boolean;
  settings: AppSettings;
  onSetSettings: (patch: MangaReaderLayout) => void;
  onOpenSettings: () => void;
  onOpenMangaSettings: () => void;
  onOpenShortcuts: () => void;
  onBeforeNavigate: () => Promise<void>;
  onFocusBars: () => void;
}

export function ReaderHeader({
  manga,
  visible,
  settings: s,
  onSetSettings,
  onOpenSettings,
  onOpenMangaSettings,
  onOpenShortcuts,
  onBeforeNavigate,
  onFocusBars,
}: ReaderHeaderProps) {
  const barClass = visible || !s.autoHideBars ? '' : ' bar-hidden';

  return (
    <header
      className={'reader-bar reader-top organized-bar' + barClass}
      onFocus={onFocusBars}
      onPointerEnter={onFocusBars}
    >
      <div className="bar-left header-identity">
        <Breadcrumbs
          manga={manga}
          homeClassName="reader-home-btn"
          onBeforeNavigate={onBeforeNavigate}
        />
      </div>
      <div
        className="bar-center header-selectors"
        role="group"
        aria-label="Chapter and page layout"
      >
        <Dropdown
          className="fit-select"
          aria-label="Page fitting"
          title="Page fitting"
          value={s.layout}
          onChange={(e) => {
            void onBeforeNavigate();
            onSetSettings({ layout: e.target.value as typeof s.layout });
          }}
        >
          {pageFittingOptions}
        </Dropdown>
        <Dropdown
          className="size-select"
          aria-label="Maximum width in pixels"
          title="Select a width to apply Max-width mode"
          value={s.maxWidth}
          onChange={(e) => {
            void onBeforeNavigate();
            onSetSettings({ layout: 'max', maxWidth: Number(e.target.value) });
          }}
        >
          {maxWidthOptions}
        </Dropdown>
        <Dropdown
          className="mode-select"
          aria-label="Reading mode"
          title="Reading mode"
          value={s.mode}
          onChange={(e) => {
            void onBeforeNavigate();
            onSetSettings({ mode: e.target.value as typeof s.mode });
          }}
        >
          {readingModeOptions('Scroll')}
        </Dropdown>
      </div>
      <div className="bar-right header-actions">
        <IconButton
          className="manga-reader-settings-btn"
          label="Reading settings for this manga"
          onClick={onOpenMangaSettings}
        >
          <SlidersHorizontal size={19} />
        </IconButton>
        <IconButton
          className="reader-shortcuts-btn"
          label="Keyboard shortcuts"
          onClick={onOpenShortcuts}
        >
          <Keyboard size={19} />
        </IconButton>
        {!desktopAPI.isDesktop && (
          <>
            <ThemeButton />
            <IconButton className="reader-settings-btn" label="Settings" onClick={onOpenSettings}>
              <Settings size={19} />
            </IconButton>
          </>
        )}
      </div>
    </header>
  );
}
