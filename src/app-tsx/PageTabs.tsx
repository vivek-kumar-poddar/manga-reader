import { useId, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export function PageTabs<Name extends string>({
  tabs,
  icons,
  inline = false,
  label,
  value,
  onChange,
  children,
}: {
  tabs: readonly Name[];
  inline?: boolean;
  icons: Record<Name, LucideIcon>;
  label: string;
  value: Name;
  onChange: (next: Name) => void;
  children: ReactNode;
}) {
  const id = useId();

  function selectTab(next: Name) {
    if (next === value) return;
    onChange(next);
    if (!inline) window.scrollTo(0, 0);
  }

  return (
    <div className={inline ? 'inline-tab-layout' : 'settings-panel page-tab-layout'}>
      <div className={inline ? 'inline-tabs' : 'page-tabs'} role="tablist" aria-label={label}>
        {tabs.map((name, i) => {
          const Icon: LucideIcon = icons[name];
          return (
            <button
              key={name}
              type="button"
              role="tab"
              className="btn page-tab-btn"
              id={`${id}-tab-${i}`}
              aria-controls={`${id}-panel-${i}`}
              aria-selected={value === name}
              tabIndex={value === name ? 0 : -1}
              onClick={() => selectTab(name)}
              onKeyDown={(event) => {
                let next;
                if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
                  next = (i + 1) % tabs.length;
                else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
                  next = (i + tabs.length - 1) % tabs.length;
                else if (event.key === 'Home') next = 0;
                else if (event.key === 'End') next = tabs.length - 1;
                else return;
                event.preventDefault();
                selectTab(tabs[next]);
                document.getElementById(`${id}-tab-${next}`)?.focus({ preventScroll: true });
              }}
            >
              <Icon aria-hidden="true" />
              <span>{name}</span>
            </button>
          );
        })}
      </div>
      {tabs.map((name, i) => (
        <div
          key={name}
          className="settings-tab-body"
          role="tabpanel"
          id={`${id}-panel-${i}`}
          aria-labelledby={`${id}-tab-${i}`}
          hidden={value !== name}
          tabIndex={0}
        >
          {value === name && children}
        </div>
      ))}
    </div>
  );
}
