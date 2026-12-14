import { useState } from 'react';
import Dropdown from '../Dropdown';
import { Modal } from '../ImportDialogs';
import { defaultCorrection, type Correction } from './pageCorrections';

export function CorrectPage({
  page,
  current,
  close,
  save,
}: {
  page: number;
  current?: Correction;
  close: () => void;
  save: (correction: Correction) => void;
}) {
  const [draft, change] = useState(current ?? defaultCorrection);
  return (
    <Modal
      open
      title={`Correct page ${page + 1}`}
      onClose={close}
      description="Corrections apply when this page is displayed."
    >
      <form
        className="organize-title-form"
        onSubmit={(event) => {
          event.preventDefault();
          save(draft);
        }}
      >
        <label htmlFor="page-correction-rotation">Rotation</label>
        <Dropdown
          id="page-correction-rotation"
          aria-label="Rotation"
          value={draft.rotation}
          onChange={(event) =>
            change({ ...draft, rotation: Number(event.target.value) as Correction['rotation'] })
          }
        >
          <option value="0">Original</option>
          <option value="90">90° clockwise</option>
          <option value="180">180°</option>
          <option value="270">90° counterclockwise</option>
        </Dropdown>
        <label htmlFor="page-correction-trim">Trim from each edge</label>
        <Dropdown
          id="page-correction-trim"
          aria-label="Trim from each edge"
          value={draft.trim}
          onChange={(event) => change({ ...draft, trim: Number(event.target.value) })}
        >
          <option value="0">None</option>
          <option value="0.05">5%</option>
          <option value="0.1">10%</option>
          <option value="0.15">15%</option>
          <option value="0.2">20%</option>
        </Dropdown>
        <label>
          <input
            type="checkbox"
            checked={draft.split}
            onChange={(event) => change({ ...draft, split: event.currentTarget.checked })}
          />{' '}
          Split into two panels
        </label>
        <div className="button-row">
          <button type="button" className="btn secondary" onClick={() => save(defaultCorrection)}>
            Reset page
          </button>
          <button type="submit" className="btn blue">
            Apply correction
          </button>
        </div>
      </form>
    </Modal>
  );
}
