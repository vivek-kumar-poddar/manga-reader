import type { LucideIcon } from 'lucide-react';

export function TabList({
  names,
  icons,
  value,
  onChange,
  id,
  label,
  className,
  variant = 'dialog',
}: {
  names: readonly string[];
  icons?: readonly LucideIcon[];
  value: number;
  onChange: (index: number) => void;
  id: string;
  label: string;
  className: string;
  variant?: 'page' | 'dialog';
}) {
  const page = variant === 'page';
  const tabId = (index: number) => (page ? `${id}-tab-${index}` : `${id}-${index}`);
  return (
    <div className={className} role="tablist" aria-label={label}>
      {names.map((name, index) => {
        const Icon = icons?.[index];
        return (
          <button
            key={name}
            type="button"
            className={Icon ? 'btn page-tab-btn' : 'btn bookmark-tab-button'}
            role="tab"
            id={tabId(index)}
            aria-selected={value === index}
            aria-controls={page ? `${id}-panel-${index}` : `${id}-panel`}
            tabIndex={value === index ? 0 : -1}
            onClick={() => onChange(index)}
            onKeyDown={(event) => {
              let next;
              if (event.key === 'ArrowRight' || (page && event.key === 'ArrowDown'))
                next = (index + 1) % names.length;
              else if (event.key === 'ArrowLeft' || (page && event.key === 'ArrowUp'))
                next = (index + names.length - 1) % names.length;
              else if (event.key === 'Home') next = 0;
              else if (event.key === 'End') next = names.length - 1;
              else return;
              event.preventDefault();
              onChange(next);
              document.getElementById(tabId(next))?.focus({ preventScroll: page });
            }}
          >
            {Icon && <Icon size={page ? undefined : 16} aria-hidden="true" />}
            <span>{name}</span>
          </button>
        );
      })}
    </div>
  );
}
