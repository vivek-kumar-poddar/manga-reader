import type { ComponentProps, ReactNode } from 'react';
import Dropdown from '../Dropdown';

type Setting = {
  id: string;
  label: string;
  description?: string;
};

export function SettingRow({
  id,
  label,
  description,
  children,
}: Setting & { children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-info">
        <label className="setting-title" htmlFor={id}>
          {label}
        </label>
        {description && (
          <p className="subtle setting-desc" id={id + '-description'}>
            {description}
          </p>
        )}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

export function ToggleSetting({
  checked,
  onChange,
  className,
  role,
  ...setting
}: Setting & {
  checked: boolean;
  onChange: (enabled: boolean) => void;
  className?: string;
  role?: 'switch';
}) {
  return (
    <SettingRow {...setting}>
      <input
        type="checkbox"
        id={setting.id}
        className={className}
        role={role}
        aria-describedby={setting.description ? setting.id + '-description' : undefined}
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
    </SettingRow>
  );
}

export function DropdownSetting({
  id,
  label,
  description,
  ...dropdown
}: Setting & ComponentProps<typeof Dropdown>) {
  return (
    <SettingRow id={id} label={label} description={description}>
      <Dropdown id={id} aria-label={label} {...dropdown} />
    </SettingRow>
  );
}
