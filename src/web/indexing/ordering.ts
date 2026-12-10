import type { Manga } from '../../model';

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const lexical = new Intl.Collator(undefined, { sensitivity: 'base' });

export function chapterComparator(sort: Manga['sort']): (left: string, right: string) => number {
  if (sort === 'name') return lexical.compare;
  if (sort === 'reverse') return (left, right) => naturalOrder(right, left);
  return naturalOrder;
}

export function naturalOrder(a: string, b: string): number {
  const tokens = (s: string) =>
    s
      .normalize('NFC')
      .toLowerCase()
      .replace(/\b(chapter|ch)\.?\s*(?=\d)/g, 'ch ')
      .replace(/\b(volume|vol)\.?\s*(?=\d)/g, 'vol ')
      .match(/\d+(?:\.\d+)?|[^\d]+/g) || [];
  const category = (s: string) =>
    /^(prologue|opening)\b/i.test(s) ? -1 : /^(extra|bonus|special|epilogue)\b/i.test(s) ? 1 : 0;
  const categoryDiff = category(a) - category(b);
  if (categoryDiff) return categoryDiff;
  const aa = tokens(a),
    bb = tokens(b);
  for (let i = 0; i < Math.min(aa.length, bb.length); i++) {
    const x = aa[i],
      y = bb[i],
      nx = Number(x),
      ny = Number(y);
    const both = x.trim() !== '' && y.trim() !== '' && Number.isFinite(nx) && Number.isFinite(ny);
    const result = both ? nx - ny : natural.compare(x, y);
    if (result) return result;
  }
  return aa.length - bb.length || natural.compare(a, b);
}
