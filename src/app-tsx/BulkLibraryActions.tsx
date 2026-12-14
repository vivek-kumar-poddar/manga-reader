import { useState } from 'react';
import Dropdown from '../Dropdown';
import { Modal } from '../ImportDialogs';
import { markAllChapters, type Summary } from '../data';
import {
  organizationLabels,
  readTitleOrganization,
  saveTitleOrganization,
} from './titleOrganization';

export function BulkLibraryActions({
  selected,
  close,
  complete,
}: {
  selected: Summary[];
  close: () => void;
  complete: (succeeded: string[]) => void;
}) {
  const [action, setAction] = useState('organize');
  const [tags, setTags] = useState('');
  const [collections, setCollections] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  async function apply() {
    if (running) return;
    setRunning(true);
    setError('');
    const succeeded: string[] = [];
    for (const manga of selected) {
      try {
        if (action === 'organize') {
          const original = readTitleOrganization(manga.id);
          saveTitleOrganization(manga.id, {
            tags: organizationLabels([...original.tags, tags].join(',')),
            collections: organizationLabels([...original.collections, collections].join(',')),
          });
        } else {
          await markAllChapters(manga.id, action === 'read');
        }
        succeeded.push(manga.id);
      } catch {
        // Failed titles stay selected so they can be retried.
      }
    }
    setRunning(false);
    if (succeeded.length < selected.length) {
      setError(`Could not update ${selected.length - succeeded.length} selected titles.`);
    }
    complete(succeeded);
  }

  return (
    <Modal
      open
      title="Edit selected titles"
      onClose={() => {
        if (!running) close();
      }}
    >
      <form
        className="organize-title-form"
        onSubmit={(event) => {
          event.preventDefault();
          void apply();
        }}
      >
        <label htmlFor="bulk-library-action">Action for {selected.length} selected</label>
        <Dropdown
          id="bulk-library-action"
          aria-label="Bulk action"
          value={action}
          disabled={running}
          onChange={(event) => setAction(event.target.value)}
        >
          <option value="organize">Add tags or collections</option>
          <option value="read">Mark all chapters read</option>
          <option value="unread">Mark all chapters unread</option>
        </Dropdown>
        {action === 'organize' && (
          <>
            <label htmlFor="bulk-collections">Add to collections</label>
            <input
              id="bulk-collections"
              type="text"
              placeholder="Read Next, Favorites"
              value={collections}
              disabled={running}
              onChange={(event) => setCollections(event.currentTarget.value)}
            />
            <label htmlFor="bulk-tags">Add tags</label>
            <input
              id="bulk-tags"
              type="text"
              placeholder="Fantasy, Mystery"
              value={tags}
              disabled={running}
              onChange={(event) => setTags(event.currentTarget.value)}
            />
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="button-row">
          <button
            type="submit"
            className="btn blue"
            disabled={
              running ||
              !selected.length ||
              (action === 'organize' && !tags.trim() && !collections.trim())
            }
          >
            {running ? 'Applying…' : 'Apply to selected'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
