import { clearReadingTime } from '../readingTime';
import { downloadBlob } from '../downloadBlob';
import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { BookOpen, Palette, HardDrive, Info, Server } from 'lucide-react';
import { useApp } from '../app-tsx';
import { PageBack } from '../app-tsx/PageBack';
import { PageTabs } from '../app-tsx/PageTabs';
import { WebHeader } from '../app-tsx/WebHeader';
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
import ServerTab from './ServerTab';
import AboutTab from './AboutTab';

const tabIcons = {
  Reading: BookOpen,
  Appearance: Palette,
  Storage: HardDrive,
  Server,
  About: Info,
};

export default function SettingsPage() {
  const { settings: s, setSettings, notify, refresh, library } = useApp();
  const [tab, setTab] = useState<TabName>('Reading');
  const [usage, setUsage] = useState<StorageEstimate | null>(null);
  const [nativeStats, setNativeStats] = useState<StorageStats | null>(null);
  const [storageError, setStorageError] = useState('');
  const [confirmAction, setConfirmAction] = useState<'progress' | 'all' | null>(null);
  const [clearing, setClearing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);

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
    if (tab === 'Storage') {
      setConfirmAction(null);
      void updateStorage();
    }
  }, [tab, library]);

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
    <>
      <WebHeader page="settings" />
      <main className="library-main settings-page" aria-labelledby="settings-heading">
        <header className="page-heading settings-page-heading">
          <div>
            <h1 id="settings-heading" ref={heading} tabIndex={-1}>
              Settings
            </h1>
            <p>Preferences save automatically.</p>
          </div>
          <PageBack />
        </header>
        <PageTabs
          tabs={tabs}
          icons={tabIcons}
          label="Settings categories"
          value={tab}
          onChange={setTab}
        >
          {tab === 'Reading' && (
            <ReadingTab settings={s} setSettings={setSettings} change={change} />
          )}
          {tab === 'Appearance' && (
            <AppearanceTab settings={s} setSettings={setSettings} change={change} notify={notify} />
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
          {tab === 'Server' && <ServerTab />}
          {tab === 'About' && <AboutTab />}
        </PageTabs>
      </main>
    </>
  );
}
