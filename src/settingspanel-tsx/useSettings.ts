import { useApp } from '../app-tsx/AppContext';
import type { Settings } from '../model';

export function useSettings() {
  const { settings, setSettings } = useApp();
  function update(patch: Partial<Settings>) {
    setSettings({ ...settings, ...patch });
  }
  return { settings, update };
}
