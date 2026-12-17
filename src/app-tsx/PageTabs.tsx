import { TabList } from '../TabList';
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
      <TabList
        id={id}
        className={inline ? 'inline-tabs' : 'page-tabs'}
        label={label}
        names={tabs}
        icons={tabs.map((name) => icons[name])}
        value={tabs.indexOf(value)}
        onChange={(index) => selectTab(tabs[index])}
        variant="page"
      />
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
