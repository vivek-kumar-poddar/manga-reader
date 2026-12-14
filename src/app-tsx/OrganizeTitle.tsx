import { useState } from 'react';
import { Modal } from '../ImportDialogs';
import { errorMessage, type Summary } from '../data';
import {
  organizationLabels,
  readTitleOrganization,
  saveTitleOrganization,
} from './titleOrganization';

export function OrganizeTitle({ manga, close }: { manga: Summary; close: () => void }) {
  const [original] = useState(() => readTitleOrganization(manga.id));
  const [collections, setCollections] = useState(original.collections.join(', '));
  const [tags, setTags] = useState(original.tags.join(', '));
  const [error, setError] = useState('');

  return (
    <Modal
      open
      onClose={close}
      title={`Organize ${manga.title}`}
      description="Separate names with commas. Use the same collection name to group multiple titles."
    >
      <form
        className="organize-title-form"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            saveTitleOrganization(manga.id, {
              collections: organizationLabels(collections),
              tags: organizationLabels(tags),
            });
            close();
          } catch (err) {
            setError(errorMessage(err));
          }
        }}
      >
        <label htmlFor="manga-collections">Collections</label>
        <input
          id="manga-collections"
          type="text"
          value={collections}
          onChange={(event) => setCollections(event.currentTarget.value)}
          placeholder="Read Next, On Hold"
        />
        <label htmlFor="manga-tags">Tags</label>
        <input
          id="manga-tags"
          type="text"
          value={tags}
          onChange={(event) => setTags(event.currentTarget.value)}
          placeholder="Fantasy, Mystery"
        />
        {error && <p role="alert">{error}</p>}
        <div className="button-row">
          <button type="submit" className="btn blue save-title-organization-btn">
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
