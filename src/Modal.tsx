import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  className,
  restoreFocusRef,
  closeLabel = 'Close popup',
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  closeLabel?: string;
  busy?: boolean;
  restoreFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          onCloseAutoFocus={
            restoreFocusRef
              ? (event) => {
                  if (restoreFocusRef.current) {
                    event.preventDefault();
                    restoreFocusRef.current.focus({ preventScroll: true });
                  }
                }
              : undefined
          }
          {...(!description && { 'aria-describedby': undefined })}
          className={`shortcuts-modal import-modal${className ? ` ${className}` : ''}`}
        >
          <div className="dialog-heading">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button
                className="btn icon close-btn close-dialog-btn"
                aria-label={closeLabel}
                disabled={busy}
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>
          {description && <Dialog.Description>{description}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
