import { forwardRef } from 'react';
import PageImage from '../PageImage';
import type { Manga, Settings as AppSettings } from '../data';
import type { WindowRange } from '../model';
import { correctionFor, type Corrections } from './pageCorrections';

export interface ReaderContentProps {
  manga: Manga;
  ci: number;
  settings: AppSettings;
  zoom: number;
  narrow: boolean;
  visible: number[];
  singlePage: number;
  activeContinuousPage: number;
  windowRange: WindowRange;
  corrections: Corrections;
  onSetFailure: (msg: string) => void;
  onDimensionsResolved: (pageIndex: number, width: number, height: number) => void;
}

export const ReaderContent = forwardRef<HTMLDivElement, ReaderContentProps>(function ReaderContent(
  {
    manga,
    ci,
    settings: s,
    zoom,
    narrow,
    visible,
    singlePage,
    activeContinuousPage,
    windowRange,
    corrections,
    onSetFailure,
    onDimensionsResolved,
  },
  ref,
) {
  const chapter = manga.chapters[ci];
  const spread = s.mode === 'single' && visible.length > 1;
  let widthLimit = `${100 * zoom}vw`;
  if (spread) widthLimit = 'spread';
  else if (s.layout === 'height' || (s.layout === 'auto' && s.mode === 'single')) {
    widthLimit = 'height';
  } else if (!narrow && s.layout === 'auto') widthLimit = `${920 * zoom}px`;
  else if (!narrow && s.layout !== 'width' && s.maxWidth) widthLimit = `${s.maxWidth * zoom}px`;

  return (
    <div
      ref={ref}
      className={
        'reader-content ' +
        (spread ? 'spread-content ' : '') +
        (s.direction === 'rtl' ? 'rtl-spread' : '')
      }
    >
      {s.mode === 'continuous' ? (
        <>
          {windowRange.topSpacer > 0 && (
            <div
              className="reader-spacer reader-spacer-top"
              style={{ height: windowRange.topSpacer }}
              aria-hidden="true"
            />
          )}
          {chapter.pages.slice(windowRange.startIndex, windowRange.endIndex + 1).map((p, idx) => {
            const actualIndex = windowRange.startIndex + idx;
            return (
              <PageImage
                key={ci + '/' + p.path}
                m={manga}
                chapterId={chapter.id ?? chapter.name}
                page={p}
                correction={correctionFor(corrections, p.path)}
                direction={s.direction}
                index={actualIndex}
                activePage={activeContinuousPage}
                lowQuality={s.lowQuality}
                zoom={zoom}
                widthLimit={widthLimit}
                report={onSetFailure}
                onDimensionsResolved={onDimensionsResolved}
              />
            );
          })}
          {windowRange.bottomSpacer > 0 && (
            <div
              className="reader-spacer reader-spacer-bottom"
              style={{ height: windowRange.bottomSpacer }}
              aria-hidden="true"
            />
          )}
        </>
      ) : (
        visible.map((i) => (
          <PageImage
            key={ci + '/' + i}
            m={manga}
            chapterId={chapter.id ?? chapter.name}
            page={chapter.pages[i]}
            correction={correctionFor(corrections, chapter.pages[i].path)}
            direction={s.direction}
            index={i}
            activePage={singlePage}
            lowQuality={s.lowQuality}
            zoom={zoom}
            widthLimit={widthLimit}
            report={onSetFailure}
            onDimensionsResolved={onDimensionsResolved}
          />
        ))
      )}
    </div>
  );
});
