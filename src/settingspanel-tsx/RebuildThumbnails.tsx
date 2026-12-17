import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useApp } from '../app-tsx';
import { rebuildThumbnails } from '../data';
import { desktopAPI } from '../tauriBridge';

export default function RebuildThumbnails() {
  const { library, notify } = useApp();
  const task = useRef<AbortController | null>(null);
  const [status, setStatus] = useState('');
  useEffect(() => () => task.current?.abort(), []);

  async function rebuild() {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    const ids = library.map((manga) => manga.id);
    setStatus('Rebuilding thumbnails…');
    try {
      const count = await rebuildThumbnails(ids, controller.signal, (done) =>
        setStatus(`Checked ${done} of ${ids.length} titles…`),
      );
      if (count === null) notify('Cache cleared. Previews will rebuild as you browse.');
      else if (count === ids.length) notify('Thumbnails rebuilt.');
      else
        notify(`Rebuilt ${count} of ${ids.length} thumbnails. Check folder access and try again.`);
    } catch {
      notify(
        controller.signal.aborted
          ? 'Thumbnail rebuild stopped.'
          : 'Could not rebuild thumbnails. Please try again.',
      );
    } finally {
      task.current = null;
      setStatus('');
    }
  }

  return (
    <div className="setting-row setting-row-actions">
      <div className="setting-info">
        <p className="setting-desc" role="status">
          {status ||
            (desktopAPI.isDesktop
              ? 'Clear cached thumbnails and page previews. The app rebuilds them as you browse linked manga.'
              : !library.length
                ? 'Add manga to your library to rebuild thumbnails.'
                : 'Regenerate covers from accessible files. If a file is unavailable, its current preview stays in place.')}
        </p>
      </div>
      <div className="setting-control">
        {status && !desktopAPI.isDesktop ? (
          <button type="button" className="btn secondary" onClick={() => task.current?.abort()}>
            Cancel
          </button>
        ) : (
          <button
            type="button"
            className="btn secondary clear-thumbnail-cache-btn"
            disabled={!!status || (!desktopAPI.isDesktop && !library.length)}
            onClick={() => void rebuild()}
          >
            <RefreshCw aria-hidden="true" /> Rebuild thumbnails
          </button>
        )}
      </div>
    </div>
  );
}
