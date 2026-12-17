import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PageProgressControl } from './PageProgressControl';
import type { PageStore } from './pageStore';
export function extractChapterNumber(name: string, index: number): string {
  if (!name) return String(index + 1);
  const cleaned = name.replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim();
  const chMatch = cleaned.match(/(?<![a-zA-Z])(?:chapter|ch\.?|ep\.?|c)\s*#?\s*(\d+(?:\.\d+)?)/i);
  if (chMatch) {
    const num = parseFloat(chMatch[1]);
    if (!Number.isNaN(num)) return String(num);
  }
  const numMatch = cleaned.match(/\b\d+(?:\.\d+)?\b/) || cleaned.match(/\d+(?:\.\d+)?/);
  if (numMatch) {
    const num = parseFloat(numMatch[0]);
    if (!Number.isNaN(num)) return String(num);
  }
  return String(index + 1);
}

export function ReaderFooter({
  visible,
  totalPages,
  chapterNumbers,
  orderIndex,
  onChapter,
  pageStore,
  onGoPage,
  onFocusBars,
}: {
  visible: boolean;
  totalPages: number;
  chapterNumbers: string[];
  orderIndex: number;
  onChapter: (orderIndex: number) => void;
  pageStore: PageStore;
  onGoPage: (page: number) => void;
  onFocusBars: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const number = chapterNumbers[orderIndex];
  function commit() {
    if (draft && Number(draft) !== Number(number)) {
      const target = chapterNumbers.indexOf(String(Number(draft)));
      if (target >= 0) onChapter(target);
    }
    setDraft(null);
  }
  return (
    <footer
      className={'reader-bar reader-bottom' + (visible ? '' : ' bar-hidden')}
      onFocus={onFocusBars}
      onPointerEnter={onFocusBars}
    >
      <div className="page-progress-control" role="group" aria-label="Reader navigation">
        <PageProgressControl totalPages={totalPages} store={pageStore} onGoPage={onGoPage} />
        <div className="reader-chapter-picker" role="group" aria-label="Chapter navigation">
          <button
            className="btn icon"
            title="Previous chapter"
            aria-label="Previous chapter"
            disabled={orderIndex <= 0}
            onClick={() => onChapter(orderIndex - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <label className="reader-chapter-field">
            Ch.
            <input
              aria-label="Current chapter"
              title="Enter chapter number"
              type="number"
              inputMode="decimal"
              step="any"
              value={draft ?? number}
              style={{ width: Math.max(2, (draft ?? number ?? '').length) + 'ch' }}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setDraft(null);
                }
              }}
            />
          </label>
          <button
            className="btn icon"
            title="Next chapter"
            aria-label="Next chapter"
            disabled={orderIndex >= chapterNumbers.length - 1}
            onClick={() => onChapter(orderIndex + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </footer>
  );
}
