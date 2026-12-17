import { anchorPanel } from '../floating';
import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, X, FolderSync, Check, BookOpen, Pencil, Tags, Trash2 } from 'lucide-react';

export function CardMenu({
  title,
  needsRelink,
  onRelink,
  onRefreshFolder,
  onOrganize,
  onEdit,
  onQueue,
  queued,
  watching,
  onWatch,
  onMarkRead,
  onMarkUnread,
  onRemove,
}: {
  title: string;
  needsRelink: boolean;
  onRelink: () => void;
  onRefreshFolder?: () => void;
  onOrganize: () => void;
  onEdit: () => void;
  onQueue: () => void;
  queued: boolean;
  watching?: boolean;
  onWatch?: () => void;
  onMarkRead: () => void;
  onMarkUnread: () => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !summaryRef.current || !popoverRef.current) return;
    const menu = popoverRef.current;
    return anchorPanel(summaryRef.current, menu, 'bottom-end', () =>
      menu.querySelector('button')?.focus({ preventScroll: true }),
    );
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function handleOutside(event: MouseEvent | PointerEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (detailsRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Tab') {
        const items = popoverRef.current?.querySelectorAll('button');
        if (
          items &&
          (event.shiftKey ? items[0] : items[items.length - 1]) === document.activeElement
        ) {
          summaryRef.current?.focus({ preventScroll: true });
          setOpen(false);
        }
      }
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        summaryRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', handleOutside, true);
    document.addEventListener('click', handleOutside, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      document.removeEventListener('click', handleOutside, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const menuContent = (
    <div
      ref={popoverRef}
      className="menu-popover"

      onClick={(event) => {
        if ((event.target as Element).closest('button')) {
          setOpen(false);
          summaryRef.current?.focus();
        }
      }}
    >
      {needsRelink && (
        <button
          type="button"
          className="btn manga-menu-action-btn manga-menu-relink-btn"
          onClick={onRelink}
        >
          <FolderSync size={16} /> Re-link / re-index
        </button>
      )}
      {onRefreshFolder && (
        <button
          type="button"
          className="btn manga-menu-action-btn manga-menu-refresh-folder-btn"
          onClick={onRefreshFolder}
        >
          <FolderSync size={16} /> Refresh folder
        </button>
      )}
      {onWatch && (
        <button
          type="button"
          className="btn manga-menu-action-btn manga-menu-watch-folder-btn"
          onClick={onWatch}
        >
          <FolderSync size={16} /> {watching ? 'Stop watching folder' : 'Watch for new chapters'}
        </button>
      )}
      <button type="button" className="btn manga-menu-action-btn edit-manga-btn" onClick={onEdit}>
        <Pencil size={16} /> Edit manga
      </button>
      <button
        type="button"
        className={'btn manga-menu-action-btn manga-queue-btn' + (queued ? ' delete' : '')}
        onClick={onQueue}
      >
        <BookOpen size={16} /> {queued ? 'Remove from reading queue' : 'Add to reading queue'}
      </button>
      <button
        type="button"
        className="btn manga-menu-action-btn manga-menu-organize-btn"
        onClick={onOrganize}
      >
        <Tags size={16} /> Tags and collections
      </button>
      <button
        type="button"
        className="btn manga-menu-action-btn manga-menu-mark-read-btn"
        onClick={onMarkRead}
      >
        <Check size={16} /> Mark all read
      </button>
      <button
        type="button"
        className="btn manga-menu-action-btn manga-menu-mark-unread-btn"
        onClick={onMarkUnread}
      >
        <BookOpen size={16} /> Mark all unread
      </button>
      <button
        type="button"
        className="btn delete manga-menu-action-btn manga-menu-remove-btn"
        onClick={onRemove}
      >
        <Trash2 size={16} /> Remove
      </button>
    </div>
  );

  return (
    <details
      ref={detailsRef}
      open={open}
      className="card-menu"
      onToggle={(e) => {
        const nextOpen = e.currentTarget.open;
        if (nextOpen !== open) {
          setOpen(nextOpen);
        }
      }}
    >
      <summary
        className="manga-menu-toggle-btn"
        ref={summaryRef}
        aria-label={'Options for ' + title}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
      >
        <MoreHorizontal className="card-menu-dots" size={19} />
        <X className="card-menu-close dismiss-icon" size={19} />
      </summary>
      {open &&
        (typeof document !== 'undefined' ? createPortal(menuContent, document.body) : menuContent)}
    </details>
  );
}
