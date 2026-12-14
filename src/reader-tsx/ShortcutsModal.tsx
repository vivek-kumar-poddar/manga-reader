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
      description="Reader shortcuts work when a control or popup is not focused."
    >
      <table className="shortcuts-table">
        <tbody>
          {(Object.keys(shortcutActions) as ShortcutAction[]).map((action) => (
            <tr key={action}>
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
              <td>{shortcutActions[action]}</td>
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
              <td>
                <kbd>{key}</kbd>
              </td>
              <td>{value}</td>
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
        Pinch to zoom and pan on touch devices. Page swipes are disabled while zoomed. Open the
        percentage control at the bottom right to adjust zoom. Drag the center progress bar to jump
        between pages.
      </p>
    </Modal>
  );
}
