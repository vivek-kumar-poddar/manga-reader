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
import { PageProgressControl } from './PageProgressControl';
import type { PageStore } from './pageStore';
import type { Manga, Settings as AppSettings } from '../data';

export interface ReaderFooterProps {
  manga: Manga;
  ci: number;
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
  onSetSettings: (s: AppSettings) => void;
  onToggleBookmark: () => void;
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
      <div className="bar-left chapter-navigation" role="group" aria-label="Chapter navigation">
        <button
          className="btn icon prev-chapter-btn previous-next-chapter-btn"
          disabled={ci === 0}
          aria-label="Previous chapter"
          title="Previous chapter"
          onClick={() => onGoChapter(ci - 1)}
        >
          <ChevronLeft size={20} />
        </button>
        <Dropdown
          className="chapter-select"
          aria-label="Chapter"
          title={chapter.name}
          value={ci}
          onChange={(e) => onGoChapter(Number(e.target.value))}
        >
          {manga.chapters.map((c, i) => (
            <option key={c.id || `${i}:${c.name}`} value={i} title={c.name}>
              {`Ch. ${extractChapterNumber(c.name, i)}`}
            </option>
          ))}
        </Dropdown>
        <button
          className="btn icon next-chapter-btn previous-next-chapter-btn"
          disabled={ci === manga.chapters.length - 1}
          aria-label="Next chapter"
          title="Complete this chapter and open the next"
          onClick={() => onGoChapter(ci + 1)}
        >
          <ChevronRight size={20} />
        </button>
      </div>
      <PageProgressControl
        totalPages={chapter.pages.length}
        store={pageStore}
        onGoPage={onGoPage}
      />
      <div className="bar-right reading-actions" role="group" aria-label="Reading controls">
        <button
          className={'btn icon completion-button ' + (complete ? 'completed' : '')}
          title={complete ? 'Chapter completed' : 'Mark chapter completed'}
          aria-label={complete ? 'Chapter completed' : 'Mark chapter completed'}
          aria-pressed={complete}
          onClick={onMarkComplete}
        >
          <Check size={18} />
        </button>
        <span className="control-divider" aria-hidden="true" />
        <details className="bar-popover zoom-menu" name="reader-controls">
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
            <input
              type="range"
              className="zoom-slider-strip"
              aria-label="Image zoom percentage"
              min={50}
              max={300}
              step={5}
              value={Math.round(zoom * 100)}
              onChange={(e) => onChangeZoom(Math.round(Number(e.target.value)) / 100)}
            />
          </div>
        </details>
        <span className="control-divider" aria-hidden="true" />
        <button
          className={'btn icon playback-button ' + (playing ? 'active' : '')}
          title={playing ? 'Pause autoplay' : 'Start autoplay'}
          aria-label={playing ? 'Pause autoplay' : 'Start autoplay'}
          aria-pressed={playing}
          onClick={onTogglePlay}
        >
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <details className="bar-popover playback-menu" name="reader-controls">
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
                onChange={(e) =>
                  onSetSettings({
                    ...s,
                    customSeconds: e.target.value === 'custom',
                    ...(e.target.value !== 'custom' ? { seconds: Number(e.target.value) } : {}),
                  })
                }
              >
                {[2, 3, 4, 5].map((n) => (
                  <option value={n} key={n}>
                    {n}s
                  </option>
                ))}
                <option value="custom">Custom</option>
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
                  min="0.5"
                  max="120"
                  step="0.5"
                  value={s.seconds}
                  onChange={(e) =>
                    onSetSettings({
                      ...s,
                      seconds: Math.max(0.5, Math.min(120, Number(e.target.value) || 3)),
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
                    ...s,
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
    </footer>
  );
}
