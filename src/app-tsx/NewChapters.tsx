import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../ImportDialogs';
import { mangaPath } from '../paths';
import { useApp } from './AppContext';
import { errorMessage } from '../data';

export function NewChapters() {
  const { watchedFolders, notify } = useApp();
  const [open, setOpen] = useState(false);
  if (watchedFolders.ids.size === 0) return null;
  return (
    <>
      <button
        type="button"
        className="btn secondary new-chapters-btn"
        onClick={() => setOpen(true)}
      >
        New chapters{watchedFolders.entries.length > 0 && ` (${watchedFolders.entries.length})`}
      </button>
      <Modal
        open={open}
        title="New chapters"
        description="Watched folders are checked while the app is open and visible."
        onClose={() => setOpen(false)}
      >
        {watchedFolders.entries.length ? (
          <ul className="new-chapter-list">
            {watchedFolders.entries.map(({ manga, key, index, name }) => (
              <li key={JSON.stringify([manga.id, key])}>
                <Link
                  to={mangaPath(manga, index)}
                  onClick={() => watchedFolders.dismiss(manga.id, key)}
                >
                  <strong>{manga.title}</strong>
                  <span>{name}</span>
                </Link>
                <button
                  type="button"
                  className="btn secondary dismiss-new-chapter-btn"
                  aria-label={`Dismiss ${manga.title}, ${name}`}
                  onClick={() => watchedFolders.dismiss(manga.id, key)}
                >
                  Dismiss
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="subtle">No new chapters in your watched folders.</p>
        )}
        <div className="button-row">
          <button
            type="button"
            className="btn secondary check-watched-folders-btn"
            disabled={watchedFolders.checking}
            onClick={() =>
              void watchedFolders.check(true).catch((err) => notify(errorMessage(err)))
            }
          >
            {watchedFolders.checking ? 'Checking…' : 'Check now'}
          </button>
        </div>
      </Modal>
    </>
  );
}
