import { useState } from 'react';
import { Modal } from '../ImportDialogs';
import {
  describeShortcut,
  saveReaderBindings,
  shortcutActions,
  shortcutCode,
  useReaderBindings,
  type ShortcutAction,
} from './readerBindings';

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const bindings = useReaderBindings();
  const [editing, setEditing] = useState<ShortcutAction>();
  const [message, setMessage] = useState('');
  function close() {
    setEditing(undefined);
    setMessage('');
    onClose();
  }
  return (
    <Modal
      open={open}
      onClose={close}
      title="Keyboard shortcuts"
      description="Select a shortcut to change its key. Reader shortcuts work while the reading area has focus."
    >
      <table className="shortcuts-table" aria-label="Keyboard shortcuts">
        <thead>
          <tr>
            <th scope="col">Action</th>
            <th scope="col">Shortcut</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(shortcutActions) as ShortcutAction[]).map((action) => (
            <tr key={action}>
              <th scope="row">{shortcutActions[action]}</th>
              <td>
                <button
                  type="button"
                  className="btn secondary shortcut-binding-btn"
                  aria-label={`Change shortcut for ${shortcutActions[action]}`}
                  onClick={() => {
                    setEditing(action);
                    setMessage('');
                  }}
                  onKeyDown={(event) => {
                    if (editing !== action) return;
                    event.preventDefault();
                    event.stopPropagation();
                    if (event.key === 'Escape') {
                      setEditing(undefined);
                      return;
                    }
                    const code = shortcutCode(event.nativeEvent);
                    if (!code) {
                      setMessage('Press a letter, number, arrow, space, or punctuation key.');
                      return;
                    }
                    const duplicate = Object.entries(bindings).find(
                      ([key, value]) => key !== action && value === code,
                    );
                    if (duplicate) {
                      setMessage(
                        `${describeShortcut(code)} is already assigned to ${shortcutActions[duplicate[0] as ShortcutAction]}.`,
                      );
                      return;
                    }
                    try {
                      saveReaderBindings({ ...bindings, [action]: code });
                      setEditing(undefined);
                      setMessage('');
                    } catch {
                      setMessage('Could not save the shortcut.');
                    }
                  }}
                >
                  {editing === action ? 'Press a key' : describeShortcut(bindings[action])}
                </button>
              </td>
            </tr>
          ))}
          {[
            ['Escape', 'Stop auto-scroll and show bars; close an open popup first'],
            ['↑ / ↓ · Page Up / Down', 'Browser scrolling'],
            ['Home / End', 'Browser navigation to top / bottom'],
            ['Tab / Shift + Tab', 'Focus next / previous control'],
            ['Enter / Space', 'Activate a focused button'],
            ['← / → · Home / End', 'Switch tabs when a settings tab is focused'],
          ].map(([key, value]) => (
            <tr key={key}>
              <th scope="row">{value}</th>
              <td>
                <kbd>{key}</kbd>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {message && <p role="status">{message}</p>}
      <div className="button-row">
        <button
          type="button"
          className="btn secondary"
          onClick={() => {
            try {
              saveReaderBindings();
              setEditing(undefined);
              setMessage('');
            } catch {
              setMessage('Could not reset the shortcuts.');
            }
          }}
        >
          Reset default shortcuts
        </button>
      </div>
      <p className="subtle">
        Pinch to zoom and pan on touch devices. Page swipes are disabled while zoomed. Adjust zoom
        in the UI tab of Reading settings. Drag the center progress bar to jump between pages.
      </p>
    </Modal>
  );
}
