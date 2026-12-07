import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { BookOpen, Download, X } from 'lucide-react';
import { getCover, type Manga, type Issue } from './data';
import { desktopAPI, type ImportedTitleSummaryDto } from './tauriBridge';

export type ImportedTitleDisplay = Manga | ImportedTitleSummaryDto;

function ImportedTitle({ manga, onClose }: { manga: ImportedTitleDisplay; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const chapters = 'chapters' in manga ? manga.chapters.length : manga.chapterCount;
  const pages =
    'chapters' in manga ? manga.chapters.reduce((n, c) => n + c.pages.length, 0) : manga.pageCount;
  const cover = 'cover' in manga ? manga.cover : undefined;

  useEffect(() => {
    let live = true;
    let objectUrl = '';
    if (desktopAPI.isDesktop && desktopAPI.getCoverImageUrl) {
      setUrl(desktopAPI.getCoverImageUrl(manga.id, manga.updatedAt));
      return;
    }
    if (cover) {
      objectUrl = URL.createObjectURL(cover);
      setUrl(objectUrl);
    } else {
      void getCover(manga.id).then((blob) => {
        if (live && blob) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      });
    }
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [manga.id, manga.updatedAt, cover]);

  return (
    <article className="import-success-title">
      <div className="import-success-cover">
        {url ? (
          <img
            src={url}
            alt={manga.title + ' cover'}
            onError={() => {
              setUrl('');
            }}
          />
        ) : (
          <BookOpen size={42} />
        )}
      </div>
      <div className="import-success-info">
        <h2>{manga.title}</h2>
        <dl>
          <div>
            <dt>Chapters</dt>
            <dd>{chapters.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Pages</dt>
            <dd>{pages.toLocaleString()}</dd>
          </div>
        </dl>
        <button className="btn import-success-ok" onClick={onClose}>
          OK
        </button>
      </div>
    </article>
  );
}

export default function ImportComplete({
  titles,
  issues,
  issueCount = issues.length,
  onClose,
  onExport,
  onRetry,
}: {
  titles: ImportedTitleDisplay[];
  issues: Issue[];
  issueCount?: number;
  onClose: () => void;
  onExport: () => void;
  onRetry: () => void;
}) {
  return (
    <Dialog.Root open onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="shortcuts-modal import-success-modal">
          <Dialog.Title className="sr-only">
            {titles.length ? 'Import complete' : 'Import needs attention'}
          </Dialog.Title>
          <Dialog.Description className="sr-only">
            Review imported titles, chapter counts and page counts.
          </Dialog.Description>
          <Dialog.Close asChild>
            <button
              className="btn icon close-btn import-success-close"
              aria-label="Close import result"
            >
              <X size={20} />
            </button>
          </Dialog.Close>
          <div className="import-success-items">
            {titles.map((m) => (
              <ImportedTitle key={m.id} manga={m} onClose={onClose} />
            ))}
            {!titles.length && <h2>No titles were added</h2>}
          </div>
          {issues.length > 0 && (
            <details className="import-success-issues">
              <summary className="import-report-issues-toggle">
                {issueCount} {issueCount === 1 ? 'item needs' : 'items need'} attention
              </summary>
              <ul className="issue-list">
                {issues.slice(0, 100).map((issue, i) => (
                  <li key={i}>
                    <strong>{issue.path}</strong>
                    <span>{issue.reason}</span>
                  </li>
                ))}
              </ul>
              <div className="button-row">
                <button className="btn secondary download-import-report-btn" onClick={onExport}>
                  <Download size={16} /> Download report
                </button>
                <button className="btn secondary retry-import-titles-btn" onClick={onRetry}>
                  Retry affected titles
                </button>
              </div>
            </details>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
