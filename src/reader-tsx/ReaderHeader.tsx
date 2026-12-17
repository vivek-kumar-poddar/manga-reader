import { useState, useEffect, useRef } from 'react';
import { Keyboard, Settings, Play, Pause, Bookmark, List } from 'lucide-react';
import { Breadcrumbs } from '../app-tsx/Breadcrumbs';
import { IconButton } from '../app-tsx';
import SearchField from '../SearchField';
import { extractChapterNumber } from './ReaderFooter';
import { Modal } from '../Modal';

export function ReaderHeader({
  playing,
  bookmarked,
  onPlay,
  onBookmark,
  onSettings,
  onShortcuts,
  onBeforeNavigate,
  chapters,
  lastRead,
  ci,
  onChapter,
}: {
  playing: boolean;
  bookmarked: boolean;
  onPlay: () => void;
  onBookmark: () => void;
  onSettings: () => void;
  onShortcuts: () => void;
  onBeforeNavigate: () => Promise<void>;
  lastRead?: number;
  chapters: { index: number; name: string }[];
  ci: number;
  onChapter: (index: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const chapterTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function move(event: PointerEvent) {
      if (event.pointerType === 'mouse' && !open) {
        setExpanded(event.clientX >= document.documentElement.clientWidth * 0.75);
      }
    }
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, [open]);
  const rows = open
    ? chapters
        .map(({ index, name }, order) => {
          const [whole, fraction] = extractChapterNumber(name, order).split('.');
          const label = 'Ch. ' + whole.padStart(3, '0') + (fraction ? '.' + fraction : '');
          const status = index === ci ? 'Reading Now' : index === lastRead ? 'Last Read' : '';
          return { index, name, label, status };
        })
        .filter(({ name, label, status }) =>
          (label + ' ' + name + ' ' + status).toLowerCase().includes(query.trim().toLowerCase()),
        )
    : [];
  function closeChapters() {
    setExpanded(true);
    setOpen(false);
    setQuery('');
  }
  return (
    <>
      <aside className="reader-rail-edge" aria-label="Reader controls" data-expanded={expanded}>
        <button
          className="reader-rail-handle"
          aria-label="Reader controls"
          aria-controls="reader-rail"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        />
        <div id="reader-rail" className="reader-bar reader-rail">
          <Breadcrumbs compact onBeforeNavigate={onBeforeNavigate} />
          <button
            ref={chapterTrigger}
            className="btn icon"
            aria-label="Chapters"
            title="Chapters"
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            <List size={19} />
          </button>
          <IconButton label="Reader settings" onClick={onSettings}>
            <Settings size={19} />
          </IconButton>
          <IconButton label="Keyboard shortcuts" onClick={onShortcuts}>
            <Keyboard size={19} />
          </IconButton>
          <IconButton label={playing ? 'Pause autoplay' : 'Start autoplay'} onClick={onPlay}>
            {playing ? <Pause size={19} /> : <Play size={19} />}
          </IconButton>
          <button
            className={bookmarked ? 'btn icon delete' : 'btn icon'}
            title={bookmarked ? 'Remove bookmark' : 'Bookmark page'}
            aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark page'}
            aria-pressed={bookmarked}
            onClick={onBookmark}
          >
            <Bookmark size={19} fill={bookmarked ? 'currentColor' : 'none'} />
          </button>
        </div>
      </aside>
      <Modal
        open={open}
        onClose={closeChapters}
        restoreFocusRef={chapterTrigger}
        title="Chapters"
        className="reader-chapters"
      >
        <SearchField
          aria-label="Search chapters"
          placeholder="Search chapters"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <div className="reader-chapter-list">
          {rows.map(({ index, name, label, status }) => (
            <button
              className="btn secondary"
              aria-current={ci === index ? 'page' : undefined}
              data-last-read={status === 'Last Read' || undefined}
              title={name}
              key={index}
              onClick={() => {
                closeChapters();
                if (index !== ci) onChapter(index);
              }}
            >
              <span className="reader-chapter-name">
                <strong>{label}</strong>
                {!/^(?:ch(?:apter)?\.?\s*)?\d+(?:\.\d+)?$/i.test(name.trim()) && (
                  <small>{name}</small>
                )}
              </span>
              {status && <span className="reader-chapter-status">{status}</span>}
            </button>
          ))}
          {!rows.length && <p role="status">No matching chapters.</p>}
        </div>
      </Modal>
    </>
  );
}
