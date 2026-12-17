import type { ReactNode, Ref } from 'react';

export function IconButton({
  label,
  children,
  onClick,
  className = '',
  currentPage,
  buttonRef,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  className?: string;
  currentPage?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={['btn icon', className].filter(Boolean).join(' ')}
      title={label}
      aria-label={label}
      aria-current={currentPage ? 'page' : undefined}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
