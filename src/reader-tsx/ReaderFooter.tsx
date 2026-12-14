import { anchorDetails } from '../floating';
import {
  maxPlaybackSeconds,
  minPlaybackSeconds,
  parsePlaybackInput,
  selectPlaybackPreset,
} from '../playbackSettings';
import { playbackSpeedOptions } from '../readerOptions';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Check,
  ChevronDown,
  Play,
  Pause,
  MoreHorizontal,
  Bookmark,
  BookMarked,
} from 'lucide-react';
import Dropdown from '../Dropdown';
import { PageProgressControl, ProgressSlider } from './PageProgressControl';
import type { PageStore } from './pageStore';
import type { Manga, Settings as AppSettings } from '../data';

export interface ReaderFooterProps {
  manga: Manga;
  ci: number;
  chapterOrder: number[];
  chapterNames: string[];
  previousChapterIndex?: number;
  nextChapterIndex?: number;
  visible: boolean;
  settings: AppSettings;
  pageStore: PageStore;
  zoom: number;
  playing: boolean;
  complete: boolean;
  bookmarked: boolean;
  groupIndex: number;
  totalGroups: number;
  onGoChapter: (index: number) => void;
  onGoPage: (pageIndex: number) => void;
  onMarkComplete: () => void;
  onChangeZoom: (newZoom: number) => void;
  onTogglePlay: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onSetSettings: (
    patch: Partial<Pick<AppSettings, 'seconds' | 'customSeconds' | 'endAction' | 'advance'>>,
  ) => void;
  onToggleBookmark: () => void;
  onCorrectPage: () => void;
  onStep: (dir: number) => void;
  onBeforeNavigate: () => Promise<void>;
  onFocusBars: () => void;
}

export function extractChapterNumber(name: string, index: number): string {
  if (!name) return String(index + 1);
  const cleaned = name.replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim();
  const chMatch = cleaned.match(/(?<![a-zA-Z])(?:chapter|ch\.?|ep\.?|c)\s*#?\s*(\d+(?:\.\d+)?)/i);
  if (chMatch) {
    const num = parseFloat(chMatch[1]);
    if (!Number.isNaN(num)) return String(num);
  }
  const numMatch = cleaned.match(/\b\d+(?:\.\d+)?\b/) || cleaned.match(/\d+(?:\.\d+)?/);
  if (numMatch) {
    const num = parseFloat(numMatch[0]);
    if (!Number.isNaN(num)) return String(num);
  }
  return String(index + 1);
}

export function ReaderFooter({
  manga,
  ci,
  chapterOrder,
  chapterNames,
  previousChapterIndex,
  nextChapterIndex,
  visible,
  settings: s,
  pageStore,
  zoom,
  playing,
  complete,
  bookmarked,
  groupIndex,
  totalGroups,
  onGoChapter,
  onGoPage,
  onMarkComplete,
  onChangeZoom,
  onTogglePlay,
  onSetSettings,
  onToggleBookmark,
  onCorrectPage,
  onStep,
  onBeforeNavigate,
  onFocusBars,
}: ReaderFooterProps) {
  const navigate = useNavigate();
  const chapter = manga.chapters[ci];
  const barClass = visible || !s.autoHideBars ? '' : ' bar-hidden';

  return (
    <footer
      className={'reader-bar reader-bottom organized-bar' + barClass}
      onFocus={onFocusBars}
      onPointerEnter={onFocusBars}
    >
      <div className="bar-left reading-actions" role="group" aria-label="Reading controls">
        <button
          className={'btn icon completion-button ' + (complete ? 'completed' : '')}
          title={complete ? 'Chapter completed' : 'Mark chapter completed'}
          aria-label={complete ? 'Chapter completed' : 'Mark chapter completed'}
          aria-pressed={complete}
          onClick={onMarkComplete}
        >
          <Check size={18} />
        </button>
        <details ref={anchorDetails} className="bar-popover zoom-menu" name="reader-controls">
          <summary className="zoom-trigger" aria-label="Image zoom" title="Image zoom">
            <span className="zoom-value">{Math.round(zoom * 100)}%</span>
            <ChevronDown size={12} />
          </summary>
          <div className="bar-popover-panel zoom-popover-panel">
            <div className="zoom-panel-header">
              <button
                className="btn secondary zoom-reset-btn"
                onClick={() => onChangeZoom(1)}
                disabled={zoom === 1}
                title="Reset zoom to 100%"
              >
                Reset
              </button>
              <span className="zoom-current-val">{Math.round(zoom * 100)}%</span>
            </div>
            <ProgressSlider
              className="zoom-slider-strip"
              aria-label="Image zoom percentage"
              aria-valuetext={Math.round(zoom * 100) + '%'}
              min={50}
              max={300}
              step={5}
              value={Math.round(zoom * 100)}
              onChange={(e) => onChangeZoom(Math.round(Number(e.target.value)) / 100)}
            />
          </div>
        </details>
        <button
          className={'btn icon playback-button ' + (playing ? 'active' : '')}
          title={playing ? 'Pause autoplay' : 'Start autoplay'}
          aria-label={playing ? 'Pause autoplay' : 'Start autoplay'}
          aria-pressed={playing}
          onClick={onTogglePlay}
        >
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <details ref={anchorDetails} className="bar-popover playback-menu" name="reader-controls">
          <summary
            className="btn icon reader-playback-menu-btn"
            aria-label="Autoplay and bookmark options"
            title="Autoplay and bookmarks"
          >
            <MoreHorizontal size={18} />
          </summary>
          <div className="bar-popover-panel">
            <label>
              {s.mode === 'continuous' ? 'Sec / screen' : 'Sec / page'}
              <Dropdown
                className="reader-playback-seconds-select"
                aria-label={
                  s.mode === 'continuous'
                    ? 'Seconds per screen presets'
                    : 'Seconds per page presets'
                }
                value={s.customSeconds ? 'custom' : s.seconds}
                onChange={(e) => onSetSettings(selectPlaybackPreset(e.target.value, s.seconds))}
              >
                {playbackSpeedOptions('s')}
              </Dropdown>
            </label>
            {s.customSeconds && (
              <label>
                Custom
                <input
                  className="reader-custom-playback-seconds-input"
                  aria-label={
                    s.mode === 'continuous'
                      ? 'Custom seconds per screen'
                      : 'Custom seconds per page'
                  }
                  type="number"
                  min={minPlaybackSeconds}
                  max={maxPlaybackSeconds}
                  step="0.5"
                  value={s.seconds}
                  onChange={(e) =>
                    onSetSettings({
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
                value={s.endAction}
                onChange={(e) =>
                  onSetSettings({
                    endAction: e.target.value as typeof s.endAction,
                    advance: e.target.value === 'next',
                  })
                }
              >
                <option value="next">Next chapter</option>
                <option value="stop">Stop</option>
                <option value="replay">Replay</option>
              </Dropdown>
            </label>
            <div className="popover-menu-actions">
              <button
                type="button"
                className="btn secondary correct-reader-page-btn"
                onClick={onCorrectPage}
              >
                Correct page
              </button>
              <button
                className={
                  bookmarked
                    ? 'btn delete reader-bookmark-btn'
                    : 'btn secondary reader-bookmark-btn'
                }
                onClick={onToggleBookmark}
              >
                <Bookmark size={16} />
                {bookmarked ? 'Remove bookmark' : 'Bookmark page'}
              </button>
              <button
                className="btn secondary reader-bookmarks-btn"
                onClick={async () => {
                  await onBeforeNavigate();
                  navigate('/bookmarks');
                }}
              >
                <BookMarked size={16} /> Bookmarks
              </button>
              {s.mode === 'single' && (
                <div className="popover-page-buttons">
                  <button
                    className="btn secondary previous-next-page-btn"
                    disabled={groupIndex === 0}
                    onClick={() => onStep(-1)}
                  >
                    <ChevronLeft size={16} /> Prev
                  </button>
                  <button
                    className="btn secondary previous-next-page-btn"
                    disabled={groupIndex === totalGroups - 1}
                    onClick={() => onStep(1)}
                  >
                    Next <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </details>
      </div>
      <PageProgressControl
        totalPages={chapter.pages.length}
        store={pageStore}
        onGoPage={onGoPage}
      />
      <div className="bar-right chapter-navigation" role="group" aria-label="Chapter navigation">
        <button
          className="btn icon prev-chapter-btn previous-next-chapter-btn"
          disabled={previousChapterIndex === undefined}
          aria-label="Previous chapter"
          title="Previous chapter"
          onClick={() => {
            if (previousChapterIndex !== undefined) onGoChapter(previousChapterIndex);
          }}
        >
          <ChevronLeft size={20} />
        </button>
        <Dropdown
          className="chapter-select"
          aria-label="Chapter"
          title={chapterNames[chapterOrder.indexOf(ci)]}
          value={ci}
          onChange={(e) => onGoChapter(Number(e.target.value))}
        >
          {chapterOrder.map((index, i) => (
            <option key={index} value={index} title={chapterNames[i]}>
              {`Ch. ${extractChapterNumber(chapterNames[i], i)}`}
            </option>
          ))}
        </Dropdown>
        <button
          className="btn icon next-chapter-btn previous-next-chapter-btn"
          disabled={nextChapterIndex === undefined}
          aria-label="Next chapter"
          title="Complete this chapter and open the next"
          onClick={() => {
            if (nextChapterIndex !== undefined) onGoChapter(nextChapterIndex);
          }}
        >
          <ChevronRight size={20} />
        </button>
      </div>
    </footer>
  );
}
