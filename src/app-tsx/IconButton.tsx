import type { ReactNode } from 'react';

export function IconButton({
  label,
  children,
  onClick,
  className = '',
  currentPage,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  className?: string;
  currentPage?: boolean;
}) {
  return (
    <button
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
