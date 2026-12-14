import { clearReadingTime } from '../readingTime';
import { downloadBlob } from '../downloadBlob';
import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { ArrowLeft, BookOpen, Palette, HardDrive, Info, Server } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../app-tsx';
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
  const navigate = useNavigate();
  const { state } = useLocation();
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

  function selectTab(next: TabName) {
    if (next === tab) return;
    setTab(next);
    window.scrollTo(0, 0);
  }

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
          {state?.backToPreviousPage === true ? (
            <button
              className="btn secondary back-from-settings-btn"
              type="button"
              onClick={() => navigate(-1)}
            >
              <ArrowLeft aria-hidden="true" /> Back
            </button>
          ) : (
            <Link className="btn secondary back-from-settings-btn" to="/">
              <ArrowLeft aria-hidden="true" /> Home
            </Link>
          )}
        </header>
        <div className="settings-panel settings-page-panel">
          <div className="settings-tabs" role="tablist" aria-label="Settings categories">
            {tabs.map((name, i) => {
              const Icon = tabIcons[name];
              return (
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
                  onClick={() => selectTab(name)}
                  onKeyDown={(e) => {
                    let next = i;
                    if (e.key === 'ArrowRight' || e.key === 'ArrowDown')
                      next = (i + 1) % tabs.length;
                    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
                      next = (i + tabs.length - 1) % tabs.length;
                    else if (e.key === 'Home') next = 0;
                    else if (e.key === 'End') next = tabs.length - 1;
                    else return;
                    e.preventDefault();
                    selectTab(tabs[next]);
                    document
                      .getElementById('settings-tab-' + tabs[next])
                      ?.focus({ preventScroll: true });
                  }}
                >
                  <Icon aria-hidden="true" />
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
          {tabs.map((name) => (
            <div
              key={name}
              className="settings-tab-body"
              role="tabpanel"
              id={'settings-panel-' + name}
              aria-labelledby={'settings-tab-' + name}
              hidden={tab !== name}
              tabIndex={0}
            >
              {tab === name && name === 'Reading' && (
                <ReadingTab settings={s} setSettings={setSettings} change={change} />
              )}
              {tab === name && name === 'Appearance' && (
                <AppearanceTab
                  settings={s}
                  setSettings={setSettings}
                  change={change}
                  notify={notify}
                />
              )}
              {tab === name && name === 'Storage' && (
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
              {tab === name && name === 'Server' && <ServerTab />}
              {tab === name && name === 'About' && <AboutTab />}
            </div>
          ))}
        </div>
      </main>
    </>
  );
}
