import type { ImportCoverSource, ImportPlan } from './importTypes';
import { isRootCover } from './web/indexing/chapterPaths';
import Dropdown from './Dropdown';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X, Folder, FileImage, ChevronDown, type LucideIcon } from 'lucide-react';
import {
  chapterGroups,
  chapterPreviews,
  splitSource,
  getManga,
  type Source,
  type Summary,
  type Manga,
  type ChapterPreview,
} from './data';
import { desktopAPI } from './tauriBridge';

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  className,
  restoreFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  restoreFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          onCloseAutoFocus={
            restoreFocusRef
              ? (event) => {
                  if (restoreFocusRef.current) {
                    event.preventDefault();
                    restoreFocusRef.current.focus({ preventScroll: true });
                  }
                }
              : undefined
          }
          {...(!description && { 'aria-describedby': undefined })}
          className={`shortcuts-modal import-modal${className ? ` ${className}` : ''}`}
        >
          <div className="dialog-heading">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button className="btn icon close-btn close-dialog-btn" aria-label="Close popup">
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>
          {description && <Dialog.Description>{description}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function DialogTabs({
  names,
  icons,
  value,
  onChange,
  id,
  label,
  className,
}: {
  names: string[];
  icons?: readonly LucideIcon[];
  value: number;
  onChange: (i: number) => void;
  id: string;
  label: string;
  className: string;
}) {
  return (
    <div
      className={`${icons ? 'page-tabs' : 'bookmark-tabs'} ${className}`}
      role="tablist"
      aria-label={label}
    >
      {names.map((n, i) => {
        const Icon = icons?.[i];
        return (
          <button
            key={n}
            type="button"
            className={icons ? 'btn page-tab-btn' : 'btn bookmark-tab-button'}
            role="tab"
            id={id + '-' + i}
            aria-selected={value === i}
            aria-controls={id + '-panel'}
            tabIndex={value === i ? 0 : -1}
            onClick={() => onChange(i)}
            onKeyDown={(e) => {
              const next =
                e.key === 'ArrowRight'
                  ? (i + 1) % names.length
                  : e.key === 'ArrowLeft'
                    ? (i + names.length - 1) % names.length
                    : e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? names.length - 1
                        : -1;
              if (next < 0) return;
              e.preventDefault();
              onChange(next);
              document.getElementById(id + '-' + next)?.focus();
            }}
          >
            {Icon && <Icon size={16} aria-hidden="true" />}
            <span>{n}</span>
          </button>
        );
      })}
    </div>
  );
}

type Node = { name: string; children?: Node[] };
const examples: { label: string; title: string; tree: Node[]; text: string }[] = [
  {
    label: 'Pages',
    title: 'Pages in one folder',
    tree: [
      {
        name: 'My manga',
        children: [{ name: '001.jpg' }, { name: '002.png' }, { name: '003.webp' }],
      },
    ],
    text: 'Select My manga. Choose One title in the import preview. All images become one chapter called Root pages. You can also select individual images.',
  },
  {
    label: 'Chapters',
    title: 'One folder per chapter',
    tree: [
      {
        name: 'My manga',
        children: [
          { name: 'thumbnail.jpg' },
          { name: 'Chapter 1', children: [{ name: '001.jpg' }, { name: '002.jpg' }] },
          { name: 'Chapter 2', children: [{ name: '001.jpg' }] },
        ],
      },
    ],
    text: 'Select My manga and keep One title. Each image-containing folder becomes a chapter. A root thumbnail or cover image supplies the cover preview.',
  },
  {
    label: 'Volumes',
    title: 'Volumes containing chapters',
    tree: [
      {
        name: 'My manga',
        children: [
          {
            name: 'Volume 1',
            children: [
              { name: 'Chapter 1', children: [{ name: '001.jpg' }] },
              { name: 'Chapter 2', children: [{ name: '001.jpg' }] },
            ],
          },
          { name: 'Volume 2', children: [{ name: 'Chapter 1', children: [{ name: '001.jpg' }] }] },
        ],
      },
    ],
    text: 'Select My manga and keep One title. Chapter labels retain their complete group path, such as Volume 1 / Chapter 1. Choose natural, filename, or reverse ordering in the preview.',
  },
  {
    label: 'Collection',
    title: 'A parent folder with several manga',
    tree: [
      {
        name: 'My collection',
        children: [
          { name: 'Manga A', children: [{ name: 'Chapter 1', children: [{ name: '001.jpg' }] }] },
          { name: 'Manga B', children: [{ name: 'Chapter 1', children: [{ name: '001.jpg' }] }] },
        ],
      },
    ],
    text: 'Select My collection, then choose Multiple titles in the import preview. Each immediate subfolder becomes a separate title. You can review every title before importing.',
  },
  {
    label: 'Mixed',
    title: 'Mixed folder depths',
    tree: [
      {
        name: 'My manga',
        children: [
          { name: 'opening.jpg' },
          {
            name: 'Chapter 1',
            children: [{ name: '001.jpg' }, { name: 'Extras', children: [{ name: 'bonus.png' }] }],
          },
          { name: 'Chapter 2', children: [{ name: '001.jpg' }] },
        ],
      },
    ],
    text: 'Choose One title. Root pages, Chapter 1, Chapter 1 / Extras, and Chapter 2 become separate chapters. Images are never silently merged across folders. The preview shows the grouping.',
  },
  {
    label: 'Batch',
    title: 'Multiple dropped folders or selected images',
    tree: [
      { name: 'Manga A', children: [{ name: '001.jpg' }, { name: '002.jpg' }] },
      { name: 'Manga B', children: [{ name: 'Chapter 1', children: [{ name: '001.jpg' }] }] },
      { name: 'Loose selected images', children: [{ name: 'page-1.png' }, { name: 'page-2.png' }] },
    ],
    text: 'Drop multiple folders or PDF files to import separate titles. Loose images form one title named Selected images, which you can rename before importing.',
  },
];

function Tree({ nodes }: { nodes: Node[] }) {
  return (
    <ul className="folder-tree">
      {nodes.map((n, i) => (
        <li key={n.name + i}>
          <span>
            {n.children ? <Folder size={16} /> : <FileImage size={15} />} {n.name}
          </span>
          {n.children && <Tree nodes={n.children} />}
        </li>
      ))}
    </ul>
  );
}

export function SupportedDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState(0);
  const example = examples[tab];
  return (
    <Modal open={open} onClose={onClose} className="supported-modal" title="What’s supported">
      <DialogTabs
        label="Folder examples"
        className="example-tabs"
        names={examples.map((example) => example.label)}
        value={tab}
        onChange={setTab}
        id="folder-examples"
      />
      <div className="support-content" key={tab}>
        <div
          id="folder-examples-panel"
          tabIndex={0}
          role="tabpanel"
          aria-labelledby={'folder-examples-' + tab}
          className="example-body"
        >
          <div className="example-copy">
            <h3>{example.title}</h3>
            <p>{example.text}</p>
          </div>
          <Tree nodes={example.tree} />
        </div>
        <div className="support-note">
          <section>
            <h3>Image formats</h3>
            <p>
              JPG, PNG, WebP, GIF, AVIF, BMP and SVG are supported. HEIC, TIFF and other formats
              depend on your browser’s image support. The import report lists unreadable files.
            </p>
            {desktopAPI.stageComicArchive && (
              <p>
                On Windows, drop a CBZ or ZIP of images into the upload area. Imported pages are
                kept in app storage.
              </p>
            )}
          </section>
          <section>
            <h3>Folder access</h3>
            <p>
              Reader skips hidden and system files and scans up to 64 folder levels. If you select
              files directly, link them again after reloading. Your progress stays saved.
            </p>
          </section>
        </div>
      </div>
    </Modal>
  );
}

export type { ImportCoverSource, ImportPlan } from './importTypes';

function webPreviewCover(source: Source): ImportCoverSource | undefined {
  for (const [path, file] of source.files) {
    if (isRootCover(path)) return file;
  }
  return source.files.values().next().value;
}

export function ImportDialog({
  sources,
  target,
  library,
  onClose,
  onImport,
}: {
  sources: Source[];
  target?: Manga;
  library: Summary[];
  onClose: () => void;
  onImport: (plans: ImportPlan[]) => void;
}) {
  const formId = useId();
  const isDesktopPlanning =
    desktopAPI.isDesktop &&
    Boolean(desktopAPI.planDesktopImport) &&
    sources.every((s) => Boolean(s.localPath));

  const [modes, setModes] = useState<boolean[]>(sources.map(() => false));
  const [targetOverrides, setTargetOverrides] = useState<Array<Record<string, string | null>>>(() =>
    sources.map(() => ({})),
  );
  const editedTitlesRef = useRef<Map<string, string>>(new Map());
  const [plans, setPlans] = useState<ImportPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [contentMismatch, setContentMismatch] = useState(false);
  const [targetTitles, setTargetTitles] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    setConfirmed(false);
    void (async () => {
      const list: ImportPlan[] = [];
      if (isDesktopPlanning) {
        for (let i = 0; i < sources.length; i++) {
          const source = sources[i];
          const overrides = targetOverrides[i];
          const res = await desktopAPI.planDesktopImport!(
            source.localPath!,
            modes[i],
            target?.id,
            overrides && Object.keys(overrides).length > 0 ? overrides : undefined,
          );
          for (let j = 0; j < res.plans.length; j++) {
            const p = res.plans[j];
            const editedTitle = editedTitlesRef.current.get(`${i}:${j}`);
            const title = editedTitle !== undefined ? editedTitle : p.title;
            list.push({
              source: {
                title,
                localPath: p.localPath,
                files: new Map(),
                issues: p.issues,
                desktopCandidateCount: p.candidateCount,
                desktopChapters: p.chapters,
              },
              targetId: p.targetId ?? undefined,
              sort: (p.sort as Manga['sort']) || 'natural',
              sourceIdx: i,
              subIdx: j,
              chapters: p.chapters,
              previewCover: p.coverPath
                ? desktopAPI.getPageImageUrl?.({
                    mangaId: 'import-preview',
                    localPath: p.localPath,
                    pagePath: p.coverPath,
                    transform: 'fit_320x420',
                  })
                : undefined,
              candidateCount: p.candidateCount,
              targetTitle: p.targetTitle ?? undefined,
              contentMismatch: p.contentMismatch,
              duplicateFolder: p.duplicateFolder,
              addSeparately: overrides?.[String(j)] === null,
              titleMismatch:
                p.targetTitle !== undefined && p.targetTitle !== null
                  ? p.targetTitle !== title
                  : false,
            });
          }
        }
      } else {
        for (let i = 0; i < sources.length; i++) {
          const children = modes[i] ? await splitSource(sources[i]) : [sources[i]];
          for (const [j, source] of children.entries()) {
            let duplicate: Summary | undefined;
            for (const candidate of library) {
              if (source.handle && candidate.handle) {
                try {
                  if (await source.handle.isSameEntry(candidate.handle)) {
                    duplicate = candidate;
                    break;
                  }
                } catch {}
              }
            }
            const previous = duplicate ? await getManga(duplicate.id) : undefined;
            const chapters = chapterPreviews(source);
            const duplicateFolder =
              previous &&
              (previous.imageCount !== undefined
                ? source.files.size <= previous.imageCount
                : chapters.reduce((sum, chapter) => sum + chapter.pageCount, 0) <=
                  previous.chapters.reduce((sum, chapter) => sum + chapter.pages.length, 0));
            const editedTitle = editedTitlesRef.current.get(`${i}:${j}`) ?? duplicate?.title;
            list.push({
              duplicateFolder,
              source: editedTitle === undefined ? source : { ...source, title: editedTitle },
              targetId: target?.id || duplicate?.id,
              sort: target?.sort || duplicate?.sort || 'natural',
              sourceIdx: i,
              subIdx: j,
              chapters,
              previewCover: webPreviewCover(source),
            });
          }
        }
      }
      if (live) {
        setPlans(list);
        setLoading(false);
      }
    })().catch(() => {
      if (live) {
        setError('Could not prepare the import preview. Re-select the folders.');
        setLoading(false);
      }
    });
    return () => {
      live = false;
    };
  }, [sources, modes, targetOverrides, library, target, isDesktopPlanning]);

  const structuralKey = useMemo(
    () => plans.map((p, idx) => `${idx}:${p.targetId ?? 'new'}:${p.sort ?? 'natural'}`).join('|'),
    [plans],
  );

  useEffect(() => {
    if (loading || isDesktopPlanning) {
      setChecking(false);
      return;
    }
    let live = true;
    const controller = new AbortController();
    setConfirmed(false);
    setContentMismatch(false);
    setChecking(true);
    void (async () => {
      const titlesMap = new Map<string, string>();
      let hasPageMismatch = false;
      for (const plan of plans) {
        controller.signal.throwIfAborted();
        if (!plan.targetId) continue;
        const previous = target?.id === plan.targetId ? target : await getManga(plan.targetId);
        if (!previous) continue;
        titlesMap.set(plan.targetId, previous.title);
        const pageCount = previous.chapters.reduce(
          (count, chapter) => count + chapter.pages.length,
          0,
        );
        const step = Math.max(1, Math.floor(pageCount / 24));
        const sample: Manga['chapters'][number]['pages'] = [];
        let offset = 0;
        let next = 0;
        for (const chapter of previous.chapters) {
          const end = offset + chapter.pages.length;
          while (next < end && sample.length < 24) {
            sample.push(chapter.pages[next - offset]);
            next += step;
          }
          if (sample.length === 24) break;
          offset = end;
        }
        let matched = 0;
        for (const page of sample) {
          const candidate = plan.source.files.get(page.path);
          if (!candidate) continue;
          try {
            const cand = candidate as any;
            const candidateSize =
              typeof cand.size === 'number'
                ? cand.size
                : candidate instanceof File
                  ? candidate.size
                  : undefined;
            const candidateModified =
              typeof cand.modified === 'number'
                ? cand.modified
                : typeof cand.lastModified === 'number'
                  ? cand.lastModified
                  : candidate instanceof File
                    ? candidate.lastModified
                    : undefined;

            if (candidateSize !== undefined && candidateModified !== undefined) {
              if (
                page.size !== undefined &&
                page.size === candidateSize &&
                page.modified === candidateModified
              ) {
                matched++;
              }
            } else {
              const file = candidate instanceof File ? candidate : await candidate.getFile();
              if (
                page.size !== undefined &&
                page.size === file.size &&
                page.modified === file.lastModified
              ) {
                matched++;
              }
            }
          } catch {}
        }
        if (matched < sample.length * 0.5 || !sample.length) {
          hasPageMismatch = true;
        }
      }
      if (live) {
        setTargetTitles(titlesMap);
        setContentMismatch(hasPageMismatch);
      }
    })()
      .catch(() => {
        if (live) setContentMismatch(true);
      })
      .finally(() => {
        if (live) setChecking(false);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [structuralKey, loading, isDesktopPlanning]);

  const titleMismatch = plans.some((p) => {
    if (!p.targetId) return false;
    const savedTitle = isDesktopPlanning
      ? p.targetTitle
      : (targetTitles.get(p.targetId) ?? library.find((m) => m.id === p.targetId)?.title);
    return savedTitle !== undefined && savedTitle !== p.source.title;
  });

  const mismatch =
    (isDesktopPlanning ? plans.some((p) => Boolean(p.contentMismatch)) : contentMismatch) ||
    titleMismatch;

  const duplicateTargets = plans.some(
    (p, i) => p.targetId && plans.some((q, j) => j < i && q.targetId === p.targetId),
  );
  const cannotImport =
    loading ||
    checking ||
    Boolean(error) ||
    !plans.length ||
    plans.some(
      (p) =>
        !p.source.title.trim() || !(p.chapters ? p.chapters.length : chapterGroups(p.source).size),
    ) ||
    duplicateTargets ||
    (mismatch && !confirmed);

  function renderGrouping(source: Source, index: number) {
    return (
      <label className="import-choice" key={index}>
        <span>How To Import{sources.length > 1 ? ` · ${source.title}` : ''}</span>
        <Dropdown
          className="import-folder-grouping-select"
          aria-label={sources.length > 1 ? `How To Import ${source.title}` : 'How To Import'}
          value={modes[index] ? 'collection' : 'single'}
          onChange={(e) => {
            const isCollection = e.target.value === 'collection';
            for (const key of editedTitlesRef.current.keys()) {
              if (key.startsWith(`${index}:`)) editedTitlesRef.current.delete(key);
            }
            setTargetOverrides((prev) => prev.map((value, i) => (i === index ? {} : value)));
            setModes((prev) => prev.map((value, i) => (i === index ? isCollection : value)));
          }}
        >
          <option value="single">One title</option>
          <option value="collection">By folder</option>
        </Dropdown>
      </label>
    );
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="shortcuts-modal import-modal import-review-modal">
          <header className="dialog-heading">
            <Dialog.Title>Review Your Import</Dialog.Title>
            <Dialog.Description className="sr-only">
              Review the title, grouping, and chapter order before importing.
            </Dialog.Description>
            <Dialog.Close asChild>
              <button
                type="button"
                className="btn icon close-btn close-dialog-btn"
                aria-label="Close import preview"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </header>
          <form
            id={formId}
            className="import-review-body"
            onSubmit={(e) => {
              e.preventDefault();
              if (!cannotImport) onImport(plans);
            }}
          >
            {loading ? (
              <p role="status">Preparing folder preview…</p>
            ) : error ? (
              <>
                <p role="alert">{error}</p>
                {!target && sources.map(renderGrouping)}
              </>
            ) : (
              plans.map((plan, i) => {
                const groups: ChapterPreview[] = plan.chapters ?? chapterPreviews(plan.source);
                const candidateCount = plan.candidateCount ?? plan.source.files.size;
                return (
                  <Fragment key={`${plan.sourceIdx}:${plan.subIdx}`}>
                    <label className="import-title-field">
                      Title
                      <input
                        className="import-title-input"
                        value={plan.source.title}
                        onChange={(e) => {
                          const nextTitle = e.target.value;
                          if (plan.sourceIdx !== undefined && plan.subIdx !== undefined) {
                            editedTitlesRef.current.set(
                              `${plan.sourceIdx}:${plan.subIdx}`,
                              nextTitle,
                            );
                          }
                          setPlans((p) =>
                            p.map((v, j) =>
                              j === i ? { ...v, source: { ...v.source, title: nextTitle } } : v,
                            ),
                          );
                        }}
                      />
                    </label>
                    {!target &&
                      plan.sourceIdx !== undefined &&
                      plan.subIdx === 0 &&
                      renderGrouping(sources[plan.sourceIdx], plan.sourceIdx)}
                    {plan.duplicateFolder && (
                      <p role="status" className="import-duplicate-warning">
                        Manga Still Exist
                      </p>
                    )}
                    <div className="import-options">
                      <label>
                        Save as
                        <Dropdown
                          className="import-target-select"
                          aria-label="Save as"
                          value={plan.targetId || 'new'}
                          onChange={(e) => {
                            const nextTarget = e.target.value === 'new' ? null : e.target.value;
                            if (
                              isDesktopPlanning &&
                              plan.sourceIdx !== undefined &&
                              plan.subIdx !== undefined
                            ) {
                              const sIdx = plan.sourceIdx;
                              const subKey = String(plan.subIdx);
                              setTargetOverrides((prev) =>
                                prev.map((ov, j) =>
                                  j === sIdx ? { ...ov, [subKey]: nextTarget } : ov,
                                ),
                              );
                            } else {
                              setPlans((p) =>
                                p.map((v, j) =>
                                  j === i ? { ...v, targetId: nextTarget ?? undefined } : v,
                                ),
                              );
                            }
                          }}
                        >
                          <option value="new">Add separate title</option>
                          {library.map((m) => (
                            <option key={m.id} value={m.id}>
                              Update: {m.title} · {m.chapterCount} chapters
                            </option>
                          ))}
                        </Dropdown>
                      </label>
                      <label>
                        Sort
                        <Dropdown
                          className="import-sort-select"
                          aria-label="Sort"
                          value={plan.sort}
                          onChange={(e) =>
                            setPlans((p) =>
                              p.map((v, j) =>
                                j === i ? { ...v, sort: e.target.value as Manga['sort'] } : v,
                              ),
                            )
                          }
                        >
                          <option value="natural">Natural chapter order</option>
                          <option value="name">Filename order</option>
                          <option value="reverse">Reverse natural order</option>
                        </Dropdown>
                      </label>
                    </div>
                    <details className="import-chapter-preview">
                      <summary className="import-chapter-preview-toggle">
                        <span>Chapter Preview</span>
                        <span className="import-chapter-count">
                          {groups.length} {groups.length === 1 ? 'chapter' : 'chapters'} ·{' '}
                          {candidateCount} {candidateCount === 1 ? 'image' : 'images'}
                        </span>
                        <ChevronDown size={16} aria-hidden="true" />
                      </summary>
                      <table aria-label="Chapters in this title">
                        <thead>
                          <tr>
                            <th scope="col">Chapter</th>
                            <th scope="col">Pages</th>
                          </tr>
                        </thead>
                        <tbody>
                          {groups.map(({ name, pageCount }) => (
                            <tr key={name}>
                              <td>{name}</td>
                              <td>{pageCount.toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </details>
                    {plan.source.issues.length > 0 && (
                      <details className="import-discovery-issues">
                        <summary className="import-discovery-issues-toggle">
                          {plan.source.issues.length} discovery issues
                        </summary>
                        <ul>
                          {plan.source.issues.slice(0, 30).map((issue, n) => (
                            <li key={n}>
                              {issue.path}: {issue.reason}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </Fragment>
                );
              })
            )}
            {mismatch && (
              <label className="match-warning">
                <input
                  className="confirm-import-mismatch-toggle"
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                The name or page list differs from the saved title. I confirm this is the correct
                replacement folder.
              </label>
            )}
            {duplicateTargets && (
              <p role="alert">
                Two imports target the same saved title. Choose different targets or add them
                separately.
              </p>
            )}
          </form>
          <footer className="import-review-actions">
            <button
              type="button"
              className="btn delete cancel-import-preview-btn"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              className="btn blue confirm-import-btn"
              disabled={cannotImport}
            >
              Import Manga
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
