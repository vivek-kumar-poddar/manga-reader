import { useState } from 'react';
import { Modal } from '../ImportDialogs';
import Dropdown from '../Dropdown';
import { errorMessage } from '../data';
import { readProfile, useProfileValue, writeProfile } from '../profilePreferences';
import { organizationKey } from './titleOrganization';

export type LibraryFilters = {
  search: string;
  status: 'all' | 'unread' | 'has-unread' | 'reading' | 'completed' | 'bookmarked';
  tag: string;
  collection: string;
  newChapters: boolean;
};

export const defaultLibraryFilters: LibraryFilters = {
  search: '',
  status: 'all',
  tag: '',
  collection: '',
  newChapters: false,
};

type SmartCollection = { id: string; name: string; filters: LibraryFilters };
const key = 'manga-reader:smart-collections';
const empty: SmartCollection[] = [];

export function useSmartCollections() {
  return useProfileValue(key, empty);
}

export function SmartCollections({
  collections,
  active,
  filters,
  select,
}: {
  collections: SmartCollection[];
  active: SmartCollection | undefined;
  filters: LibraryFilters;
  select: (collection?: SmartCollection) => void;
}) {
  const [editor, setEditor] = useState<'new' | 'edit'>();
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  function open(mode: 'new' | 'edit') {
    setName(mode === 'edit' ? (active?.name ?? '') : '');
    setError('');
    setEditor(mode);
  }

  function save() {
    const label = name.trim();
    if (!label) return;
    try {
      const saved = readProfile(key, empty);
      const id = (editor === 'edit' && active?.id) || crypto.randomUUID();
      if (
        saved.some(
          (item) => item.id !== id && organizationKey(item.name) === organizationKey(label),
        )
      ) {
        setError('A smart collection already has that name.');
        return;
      }
      const collection = {
        id,
        name: label,
        filters: { ...filters, search: filters.search.trim() },
      };
      const exists = saved.some((item) => item.id === id);
      writeProfile(
        key,
        exists ? saved.map((item) => (item.id === id ? collection : item)) : [...saved, collection],
      );
      select(collection);
      setEditor(undefined);
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  function remove() {
    try {
      writeProfile(
        key,
        readProfile(key, empty).filter((item) => item.id !== active?.id),
      );
      select();
      setEditor(undefined);
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  return (
    <div className="smart-collection-controls">
      {collections.length > 0 && (
        <Dropdown
          aria-label="Smart collections"
          value={active?.id ?? 'none'}
          onChange={(event) => select(collections.find((item) => item.id === event.target.value))}
        >
          <option value="none">Smart collections</option>
          {[...collections]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.name}
              </option>
            ))}
        </Dropdown>
      )}
      {active && (
        <button
          className="btn secondary edit-smart-collection-btn"
          type="button"
          onClick={() => open('edit')}
        >
          Edit smart collection
        </button>
      )}
      <button
        className="btn secondary save-smart-collection-btn"
        type="button"
        onClick={() => open('new')}
      >
        {active ? 'Save as new' : 'Save smart collection'}
      </button>
      {editor && (
        <Modal
          open
          onClose={() => setEditor(undefined)}
          title={editor === 'edit' ? 'Edit smart collection' : 'Save smart collection'}
          description="Titles update automatically as they match the current Library filters."
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <label className="smart-collection-field">
              Name
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={80}
                required
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="button-row">
              {editor === 'edit' && active && (
                <button className="btn delete" type="button" onClick={remove}>
                  Delete collection
                </button>
              )}
              <button className="btn blue" type="submit" disabled={!name.trim()}>
                {editor === 'edit' ? 'Save changes' : 'Save collection'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
