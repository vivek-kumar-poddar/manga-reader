import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { BookOpen, Download, X } from 'lucide-react';
import { getCover, type Manga, type Issue } from './data';
import { desktopAPI, type ImportedTitleSummaryDto } from './tauriBridge';
import type { ImportCoverSource } from './ImportDialogs';

export type ImportPreviewTitle = Pick<
  ImportedTitleSummaryDto,
  'title' | 'chapterCount' | 'pageCount'
> & { previewCover?: ImportCoverSource };
type ImportedTitleDisplay = Manga | ImportedTitleSummaryDto | ImportPreviewTitle;

function ImportedTitle({ manga }: { manga: ImportedTitleDisplay }) {
  const [url, setUrl] = useState('');
  const [preview] = useState(() => ('previewCover' in manga ? manga.previewCover : undefined));
  const [previewUrl, setPreviewUrl] = useState(typeof preview === 'string' ? preview : '');
  const chapters = 'chapters' in manga ? manga.chapters.length : manga.chapterCount;
  const pages =
    'chapters' in manga ? manga.chapters.reduce((n, c) => n + c.pages.length, 0) : manga.pageCount;
  const cover = 'cover' in manga ? manga.cover : undefined;
  const id = 'id' in manga ? manga.id : undefined;
  const updatedAt = 'updatedAt' in manga ? manga.updatedAt : undefined;

  useEffect(() => {
    if (!preview || typeof preview === 'string') return;
    let live = true;
    let objectUrl = '';
    const file = preview instanceof Blob ? Promise.resolve(preview) : preview.getFile();
    void file
      .then((blob) => {
        if (!live) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [preview]);

  useEffect(() => {
    if (!id) return;
    let live = true;
    let objectUrl = '';
    if (desktopAPI.isDesktop && desktopAPI.getCoverImageUrl) {
      setUrl(desktopAPI.getCoverImageUrl(id, updatedAt));
      return;
    }
    if (cover) {
      objectUrl = URL.createObjectURL(cover);
      setUrl(objectUrl);
    } else {
      void getCover(id).then((blob) => {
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
  }, [id, updatedAt, cover]);

  return (
    <article className="import-success-title">
      <div className="import-success-cover">
        {url || previewUrl ? (
          <img
            src={url || previewUrl}
            alt={manga.title + ' cover'}
            onError={() => {
              if (url) setUrl('');
              else setPreviewUrl('');
            }}
          />
        ) : (
          <BookOpen size={42} />
        )}
      </div>
      <div className="import-success-info">
        <h3>{manga.title}</h3>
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
      </div>
    </article>
  );
}

type CompletedImport = {
  titles: ImportedTitleDisplay[];
  issues: Issue[];
  issueCount?: number;
  onExport: () => void;
  onRetry: () => void;
};

export default function ImportComplete(
  props: { onClose: () => void } & ({ pendingTitles: ImportPreviewTitle[] } | CompletedImport),
) {
  const pending = 'pendingTitles' in props;
  const titles = pending ? props.pendingTitles : props.titles;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && props.onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="shortcuts-modal import-modal import-review-modal import-success-modal">
          <header className="dialog-heading">
            <Dialog.Title>
              {titles.length ? 'Manga Information' : 'Import needs attention'}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                className="btn icon close-btn import-success-close"
                aria-label="Close import result"
              >
                <X size={20} />
              </button>
            </Dialog.Close>
          </header>
          <div className="import-review-body">
            <Dialog.Description className={titles.length ? 'sr-only' : undefined}>
              {titles.length
                ? 'Chapter and page counts for the selected manga.'
                : 'No titles were added. Review the issues below.'}
            </Dialog.Description>
            {titles.map((manga, index) => (
              <ImportedTitle key={`${index}:${manga.title}`} manga={manga} />
            ))}
            {!pending && props.issues.length > 0 && <ImportIssues {...props} />}
          </div>
          <footer className="import-review-actions import-success-actions">
            <Dialog.Close asChild>
              <button className="btn delete import-success-ok">OK</button>
            </Dialog.Close>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ImportIssues({ issues, issueCount = issues.length, onExport, onRetry }: CompletedImport) {
  return (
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
  );
}
