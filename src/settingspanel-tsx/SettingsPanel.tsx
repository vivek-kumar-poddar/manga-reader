import { clearReadingTime } from '../readingTime';
import { downloadBlob } from '../downloadBlob';
import { useState, useEffect, useRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { BookOpen, Palette, HardDrive, Info, X } from 'lucide-react';
import { useApp } from '../app-tsx';
import { limits, assertAtMost, withinTime } from '../limits';
import { desktopAPI, type StorageStats } from '../tauriBridge';
import {
  exportBackupBlob,
  restoreBackup,
  importBackupFromFile,
  resetProgress,
  clearLibrary,
  validateBackup,
  type Settings,
} from '../data';
import { tabs, type TabName } from './types';
import ReadingTab from './ReadingTab';
import AppearanceTab from './AppearanceTab';
import StorageTab from './StorageTab';
import AboutTab from './AboutTab';

export default function SettingsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings: s, setSettings, notify, refresh, library } = useApp();
  const [tab, setTab] = useState<TabName>('Reading');
  const [usage, setUsage] = useState<StorageEstimate | null>(null);
  const [nativeStats, setNativeStats] = useState<StorageStats | null>(null);
  const [storageError, setStorageError] = useState('');
  const [confirmAction, setConfirmAction] = useState<'progress' | 'all' | null>(null);
  const [clearing, setClearing] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function updateStorage() {
    setStorageError('');
    if (desktopAPI.isDesktop && desktopAPI.getStorageStats) {
      try {
        const stats = await desktopAPI.getStorageStats();
        setNativeStats(stats);
        return;
      } catch {
        /* Fallback to navigator.storage */
      }
    }
    try {
      const estimate = await navigator.storage?.estimate?.();
      setUsage(estimate || null);
    } catch {
      setStorageError('Could not retrieve storage details.');
    }
  }

  useEffect(() => {
    if (open) {
      setConfirmAction(null);
      void updateStorage();
    }
  }, [open, library]);

  const change = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings({ ...s, [key]: value });

  async function exportData() {
    if (desktopAPI.isDesktop && desktopAPI.exportBackupToFile) {
      const saved = await desktopAPI.exportBackupToFile();
      if (saved) {
        notify('Backup saved successfully.');
      }
      return;
    }
    downloadBlob(await exportBackupBlob(), 'manga-reader-backup.json');
  }

  async function applyImportedBackup(restore: () => Promise<Settings | null>) {
    try {
      const appliedSettings = await restore();
      if (!appliedSettings) return;
      setSettings(appliedSettings);
      await refresh();
      await updateStorage();
      notify('Backup imported. Re-link folders when requested.');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not import backup.');
    }
  }

  async function importData(file?: File) {
    if (!file) return;
    return applyImportedBackup(async () => {
      assertAtMost(file.size, limits.backupBytes, 'Backup size (bytes)');
      const text = await withinTime(file.text(), limits.ioTimeoutMs, 'Reading backup');
      const parsed = desktopAPI.isDesktop ? text : validateBackup(JSON.parse(text));
      return restoreBackup(parsed);
    });
  }

  function importFromDialog() {
    return applyImportedBackup(importBackupFromFile);
  }

  async function clear() {
    if (!confirmAction) return;
    setClearing(true);
    try {
      if (confirmAction === 'progress') {
        await resetProgress();
        clearReadingTime();
      } else {
        await clearLibrary();
      }
      await refresh();
      await updateStorage();
      notify(confirmAction === 'progress' ? 'Reading progress cleared.' : 'Manga data cleared.');
      setConfirmAction(null);
    } catch {
      notify('Could not clear data. Please try again.');
    } finally {
      setClearing(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="settings-panel tabbed-modal">
          <div className="modal-heading">
            <div className="dialog-heading">
              <Dialog.Title>Settings</Dialog.Title>
              <Dialog.Close asChild>
                <button
                  className="btn icon close-btn close-settings-btn"
                  aria-label="Close settings"
                >
                  <X size={20} />
                </button>
              </Dialog.Close>
            </div>
            <Dialog.Description>Preferences save automatically.</Dialog.Description>
          </div>
          <div className="settings-tabs" role="tablist" aria-label="Settings categories">
            {tabs.map((name, i) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-label={name}
                title={name}
                className="btn settings-tab-btn"
                id={'settings-tab-' + name}
                aria-controls={'settings-panel-' + name}
                aria-selected={tab === name}
                tabIndex={tab === name ? 0 : -1}
                onClick={() => setTab(name)}
                onKeyDown={(e) => {
                  let next = i;
                  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % tabs.length;
                  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
                    next = (i + tabs.length - 1) % tabs.length;
                  else if (e.key === 'Home') next = 0;
                  else if (e.key === 'End') next = tabs.length - 1;
                  else return;
                  e.preventDefault();
                  setTab(tabs[next]);
                  document.getElementById('settings-tab-' + tabs[next])?.focus();
                }}
              >
                {
                  {
                    Reading: <BookOpen />,
                    Appearance: <Palette />,
                    Storage: <HardDrive />,
                    About: <Info />,
                  }[name]
                }{' '}
                <span>{name}</span>
              </button>
            ))}
          </div>
          <div
            key={tab}
            className="settings-tab-body"
            role="tabpanel"
            id={'settings-panel-' + tab}
            aria-labelledby={'settings-tab-' + tab}
            tabIndex={0}
          >
            {tab === 'Reading' && (
              <ReadingTab settings={s} setSettings={setSettings} change={change} />
            )}
            {tab === 'Appearance' && (
              <AppearanceTab
                settings={s}
                setSettings={setSettings}
                change={change}
                notify={notify}
              />
            )}
            {tab === 'Storage' && (
              <StorageTab
                nativeStats={nativeStats}
                usage={usage}
                library={library}
                storageError={storageError}
                updateStorage={updateStorage}
                exportData={exportData}
                importData={importData}
                importFromDialog={importFromDialog}
                clear={clear}
                confirmAction={confirmAction}
                setConfirmAction={setConfirmAction}
                clearing={clearing}
                notify={notify}
                inputRef={input}
              />
            )}
            {tab === 'About' && <AboutTab />}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
