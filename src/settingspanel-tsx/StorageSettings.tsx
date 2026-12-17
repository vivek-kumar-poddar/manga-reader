import { useEffect, useRef, useState } from 'react';
import { Download, Upload, RefreshCw } from 'lucide-react';
import { downloadBlob } from '../downloadBlob';
import { useApp } from '../app-tsx';
import { limits, assertAtMost, withinTime } from '../limits';
import { desktopAPI, type StorageStats } from '../tauriBridge';
import {
  exportBackupBlob,
  restoreBackup,
  importBackupFromFile,
  validateBackup,
  type Settings,
} from '../data';
import { formatBytes } from './types';

export default function StorageSettings() {
  const { library, notify, refresh, setSettings } = useApp();
  const [usage, setUsage] = useState<StorageEstimate | null>(null);
  const [nativeStats, setNativeStats] = useState<StorageStats | null>(null);
  const [storageError, setStorageError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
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
    void updateStorage();
  }, [library]);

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

  return (
    <>
      <section>
        <h3>Storage on this device</h3>
        <dl className="storage-stats">
          {nativeStats ? (
            <>
              <div>
                <dt>Total storage used</dt>
                <dd>{formatBytes(nativeStats.total_bytes)}</dd>
              </div>
              <div>
                <dt>Database size</dt>
                <dd>{formatBytes(nativeStats.db_bytes)}</dd>
              </div>
              <div>
                <dt>Thumbnail & variant cache</dt>
                <dd>{formatBytes(nativeStats.cache_bytes)}</dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt>Storage used</dt>
                <dd>{usage?.usage !== undefined ? formatBytes(usage.usage) : 'Unavailable'}</dd>
              </div>
              <div>
                <dt>Estimated quota</dt>
                <dd>{usage?.quota !== undefined ? formatBytes(usage.quota) : 'Unavailable'}</dd>
              </div>
            </>
          )}
          <div>
            <dt>Library</dt>
            <dd>
              {library.length} titles · {library.reduce((n, m) => n + m.chapterCount, 0)} chapters
            </dd>
          </div>
        </dl>
        {storageError && <p role="status">{storageError}</p>}
        <div className="setting-row setting-row-actions">
          <div className="setting-info">
            <p className="subtle setting-desc">
              {nativeStats
                ? 'Reflects the local database and cached thumbnails. Manga folders remain untouched.'
                : 'Estimates database and cache usage only; manga folders stay in their original locations.'}
            </p>
          </div>
          <div className="setting-control">
            <div className="button-row">
              <button
                className="btn secondary refresh-storage-btn"
                onClick={() => void updateStorage()}
              >
                <RefreshCw size={16} /> Refresh details
              </button>
            </div>
          </div>
        </div>
      </section>
      <section>
        <h3>What is saved?</h3>
        <ul className="storage-notes">
          <li>
            <strong>Database:</strong> titles, chapter lists, page dimensions, cover previews,
            preferences, progress, and bookmarks.
          </li>
          <li>
            <strong>Disk cache:</strong> generated cover and page previews. Original manga files are
            never copied or modified.
          </li>
          <li>
            <strong>Session memory:</strong> active folder handles and nearby page buffers.
          </li>
        </ul>
        <p className="subtle">Stored locally on this device only (no cloud sync).</p>
      </section>
      <section>
        <h3>Backup &amp; restore</h3>
        <div className="setting-row setting-row-actions">
          <div className="setting-info">
            <p className="subtle setting-desc">
              Saves library metadata, progress, bookmarks, and preferences. Images and Your Stats
              are excluded. Re-link folders after restoring on another device.
            </p>
          </div>
          <div className="setting-control">
            <div className="button-row">
              <button
                className="btn secondary export-backup-btn"
                onClick={() => void exportData().catch(() => notify('Could not export backup.'))}
              >
                <Download size={16} /> Export metadata
              </button>
              <button
                className="btn blue import-backup-btn"
                onClick={() => {
                  if (desktopAPI.isDesktop && desktopAPI.importBackupFromFile) {
                    void importFromDialog();
                  } else {
                    inputRef.current?.click();
                  }
                }}
              >
                <Upload size={16} /> Import backup
              </button>
              <input
                className="backup-file-input"
                hidden
                ref={inputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => {
                  void importData(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </div>
        </div>
      </section>
      <section>
        <h3>Diagnostics</h3>
        <div className="setting-row setting-row-actions">
          <div className="setting-info">
            <p className="subtle setting-desc">
              Saves up to 50 recent diagnostic events for troubleshooting without private file data.
            </p>
          </div>
          <div className="setting-control">
            <div className="button-row">
              <button
                className="btn secondary export-diagnostics-btn"
                onClick={async () => {
                  const logs = (await desktopAPI.getDiagnostics?.()) ?? [];
                  if (!logs.length) {
                    notify('No diagnostic entries recorded.');
                    return;
                  }
                  const text = logs
                    .map(
                      (d) =>
                        `[${new Date(d.timestamp).toISOString()}] [${d.level.toUpperCase()}] [${d.operation}] ${d.code ? `(${d.code}) ` : ''}${d.safeIdentifier ? `[${d.safeIdentifier}] ` : ''}${d.message}${d.durationMs ? ` (${d.durationMs}ms)` : ''}`,
                    )
                    .join('\n');
                  if (desktopAPI.isDesktop && desktopAPI.saveFileDialog) {
                    const saved = await desktopAPI.saveFileDialog(
                      'manga-reader-diagnostics.txt',
                      text,
                    );
                    if (saved) {
                      notify('Diagnostic log saved.');
                    }
                    return;
                  }
                  downloadBlob(
                    new Blob([text], { type: 'text/plain' }),
                    'manga-reader-diagnostics.txt',
                  );
                }}
              >
                <Download size={16} /> Export diagnostic log
              </button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
