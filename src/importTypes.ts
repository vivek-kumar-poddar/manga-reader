import type { Directory, Manga } from './model';
import type { ImportedTitleSummaryDto } from './tauriBridge';

export type SourceFile = File | FileSystemFileHandle | { getFile(): Promise<File> };

export interface Issue {
  path: string;
  reason: string;
}

export interface ScanState {
  phase: 'discover' | 'index';
  done: number;
  total: number;
  title?: string;
}

export interface ScanOptions {
  signal?: AbortSignal;
  update?: (state: ScanState) => void;
}

export type PrepareChapterOptions = ScanOptions;

export interface ChapterPreview {
  name: string;
  pageCount: number;
}

export type Source = {
  title: string;
  keepOffline?: boolean;
  handle?: Directory;
  localPath?: string;
  files: Map<string, SourceFile>;
  issues: Issue[];
  desktopCandidateCount?: number;
  desktopChapters?: ChapterPreview[];
};

export type ImportCoverSource = string | Blob | { getFile(): Promise<File> };

export interface ImportPlan {
  source: Source;
  targetId?: string;
  sort: Manga['sort'];
  sourceIdx?: number;
  subIdx?: number;
  chapters?: ChapterPreview[];
  candidateCount?: number;
  targetTitle?: string;
  contentMismatch?: boolean;
  duplicateFolder?: boolean;
  addSeparately?: boolean;
  titleMismatch?: boolean;
  previewCover?: ImportCoverSource;
}

export type ImportForeground =
  | { status: 'idle' }
  | { status: 'discovering'; scan: ScanState }
  | { status: 'preview'; preview: { sources: Source[]; target?: Manga } }
  | { status: 'failed'; message: string };

export interface ImportReport {
  titles: ImportedTitleSummaryDto[];
  count: number;
  reused: number;
  issues: Issue[];
  retry: ImportPlan[];
}

export type ImportCompletion = { status: 'complete'; report: ImportReport };

export function importStatus<Completed extends ImportCompletion>(
  foreground: ImportForeground,
  activeImports: number,
  report: Completed | undefined,
): {
  state: ImportForeground | Completed | { status: 'indexing' };
  isBusy: boolean;
} {
  return {
    state:
      foreground.status === 'discovering' || foreground.status === 'preview'
        ? foreground
        : activeImports > 0
          ? { status: 'indexing' }
          : (report ?? foreground),
    isBusy: foreground.status === 'discovering' || activeImports > 0,
  };
}

export interface ImportCallbacks {
  onRefresh: () => Promise<void>;
  onNotify: (message: string) => void;
}
