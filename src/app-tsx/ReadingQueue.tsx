import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Modal } from '../ImportDialogs';
import type { Summary } from '../model';
import { saveReadingQueue, useReadingQueue } from '../readingQueue';
import { errorMessage } from '../data';
import { useApp } from './AppContext';

export function ReadingQueue({
  close,
  openTitle,
}: {
  close: () => void;
  openTitle: (manga: Summary) => Promise<void>;
}) {
  const { library, notify } = useApp();
  const queue = useReadingQueue();
  const titles = new Map(library.map((manga) => [manga.id, manga]));
  const visible = queue.flatMap((id) => {
    const manga = titles.get(id);
    return manga ? [manga] : [];
  });
  function change(next: string[]) {
    try {
      saveReadingQueue(next);
    } catch (error) {
      notify(errorMessage(error));
    }
  }
  function move(index: number, direction: number) {
    const order = visible.map(({ id }) => id);
    const next = index + direction;
    [order[next], order[index]] = [order[index], order[next]];
    change(order);
  }
  return (
    <Modal open title="Reading queue" onClose={close}>
      {visible.length === 0 ? (
        <p className="subtle">Add a manga to your queue from its card menu.</p>
      ) : (
        <ol className="new-chapter-list">
          {visible.map((manga, index) => (
            <li key={manga.id}>
              <button
                type="button"
                className="btn secondary queue-open-title-btn"
                onClick={() => {
                  close();
                  void openTitle(manga).catch((error) => notify(errorMessage(error)));
                }}
              >
                {manga.title}
              </button>
              <div className="reading-queue-actions">
                <button
                  type="button"
                  className="btn icon"
                  disabled={index === 0}
                  aria-label={`Move ${manga.title} earlier`}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  type="button"
                  className="btn icon"
                  disabled={index === visible.length - 1}
                  aria-label={`Move ${manga.title} later`}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={16} />
                </button>
                <button
                  type="button"
                  className="btn icon"
                  aria-label={`Remove ${manga.title} from queue`}
                  onClick={() => change(queue.filter((id) => id !== manga.id))}
                >
                  <X size={16} />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}
