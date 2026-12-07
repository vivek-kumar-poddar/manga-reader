import type { GeometryOptions, Page, PageOffset, WindowRange } from '../model';

export const VIRTUALIZATION_THRESHOLD = 8;

export function computeOffsets(
  pages: readonly Pick<Page, 'width' | 'height'>[],
  options: GeometryOptions,
  measuredHeights?: Record<number, number>,
): PageOffset[] {
  const offsets: PageOffset[] = [];
  let top = 0;
  const { containerWidth, viewportHeight, layout, maxWidth, zoom } = options;
  const scale = zoom === 0 || !Number.isFinite(zoom) ? 1 : Math.max(0.1, zoom);
  for (let page = 0; page < pages.length; page++) {
    let height = measuredHeights?.[page];
    if (height === undefined || !Number.isFinite(height) || height <= 0) {
      const width = Math.max(1, pages[page].width);
      const aspect = width / Math.max(1, pages[page].height);
      const nativeWidth = width * scale;
      let limit = containerWidth;
      if (layout === 'height') limit = Math.max(1, viewportHeight) * aspect * scale;
      else if (layout === 'auto') limit = 920 * scale;
      else if (layout !== 'width' && maxWidth > 0) limit = maxWidth * scale;
      const fittedWidth = Math.max(1, Math.round(Math.min(containerWidth, nativeWidth, limit)));
      height = Math.max(1, Math.round(fittedWidth / aspect));
    }
    const bottom = top + height;
    offsets.push({ page, top, height, bottom });
    top = bottom;
  }
  return offsets;
}

export function getWindowRange(
  offsets: readonly PageOffset[],
  scrollY: number,
  viewportHeight: number,
  bufferScreenCount?: number,
  threshold?: number,
): WindowRange {
  const count = offsets.length;
  const thresh = threshold ?? VIRTUALIZATION_THRESHOLD;
  if (count <= thresh) {
    return {
      startIndex: 0,
      endIndex: Math.max(0, count - 1),
      topSpacer: 0,
      bottomSpacer: 0,
    };
  }

  const safeViewportHeight =
    viewportHeight <= 0 || !Number.isFinite(viewportHeight) ? 800 : Math.max(1, viewportHeight);
  const bufScreens = Math.max(1, bufferScreenCount ?? 3);
  const buffer = safeViewportHeight * bufScreens;
  const minY = Math.max(0, scrollY - buffer);
  const maxY = scrollY + safeViewportHeight + buffer;

  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid].bottom >= minY) hi = mid;
    else lo = mid + 1;
  }
  const startIndex = lo;
  hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid].top <= maxY) lo = mid;
    else hi = mid - 1;
  }
  const endIndex = Math.min(count - 1, Math.max(startIndex, lo));

  return {
    startIndex,
    endIndex,
    topSpacer: Math.max(0, offsets[startIndex].top),
    bottomSpacer: Math.max(0, offsets[count - 1].bottom - offsets[endIndex].bottom),
  };
}
