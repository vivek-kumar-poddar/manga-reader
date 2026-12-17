import { useRef, useState, type ReactNode } from 'react';
import { Modal } from './Modal';

export function ConfirmButton({
  className = '',
  children,
  title,
  description,
  confirmLabel,
  onConfirm,
  destructive = false,
  pendingLabel = 'Working…',
  error = 'Could not finish this action. Please try again.',
  closeLabel,
  confirmFirst = false,
}: {
  className?: string;
  children: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void | Promise<void>;
  destructive?: boolean;
  pendingLabel?: string;
  error?: string;
  closeLabel?: string;
  confirmFirst?: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<'closed' | 'open' | 'busy' | 'failed'>('closed');
  const busy = state === 'busy';
  function close() {
    if (!busy) setState('closed');
  }
  async function confirm() {
    setState('busy');
    try {
      await onConfirm();
      setState('closed');
    } catch {
      setState('failed');
    }
  }
  const action = (
    <button
      type="button"
      className={destructive ? 'btn delete' : 'btn blue'}
      disabled={busy}
      onClick={() => void confirm()}
    >
      {busy ? pendingLabel : confirmLabel}
    </button>
  );
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={['btn', destructive ? 'delete' : 'secondary', className]
          .filter(Boolean)
          .join(' ')}
        aria-haspopup="dialog"
        onClick={() => setState('open')}
      >
        {children}
      </button>
      <Modal
        open={state !== 'closed'}
        onClose={close}
        title={title}
        description={description}
        className={destructive ? 'confirm-modal destructive-confirm' : 'confirm-modal'}
        restoreFocusRef={trigger}
        closeLabel={closeLabel}
        busy={busy}
      >
        {state === 'failed' && <p role="alert">{error}</p>}
        <div className="button-row">
          {confirmFirst && action}
          <button type="button" className="btn secondary" disabled={busy} onClick={close}>
            Cancel
          </button>
          {!confirmFirst && action}
        </div>
      </Modal>
    </>
  );
}
