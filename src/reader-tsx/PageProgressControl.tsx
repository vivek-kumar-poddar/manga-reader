import { memo, useSyncExternalStore, type ComponentPropsWithoutRef } from 'react';
import type { PageStore } from './pageStore';

type SliderProps = Omit<ComponentPropsWithoutRef<'input'>, 'min' | 'max' | 'value' | 'type'> & {
  min: number;
  max: number;
  value: number;
};

export function ProgressSlider({ min, max, value, className = '', ...props }: SliderProps) {
  return (
    <div className="page-progress-track">
      <div className="reader-slider-callout" aria-hidden="true">
        <span style={{ left: ((value - min) / Math.max(1, max - min)) * 100 + '%' }}>{value}</span>
      </div>
      <progress
        aria-hidden="true"
        max={Math.max(1, max - min)}
        value={max > min ? value - min : 1}
      />
      <input
        {...props}
        className={('page-progress-slider ' + className).trim()}
        type="range"
        min={min}
        max={max}
        value={value}
      />
    </div>
  );
}

export interface PageProgressControlProps {
  totalPages: number;
  store: PageStore;
  onGoPage: (pageIndex: number) => void;
}

export const PageProgressControl = memo(function PageProgressControl({
  totalPages,
  store,
  onGoPage,
}: PageProgressControlProps) {
  const currentPage = useSyncExternalStore(store.subscribe, store.getPage);

  return (
    <ProgressSlider
      aria-label="Page progress"
      aria-valuetext={`Page ${currentPage + 1} of ${totalPages}`}
      min={1}
      max={Math.max(1, totalPages)}
      step={1}
      value={currentPage + 1}
      disabled={totalPages <= 1}
      onChange={(e) => onGoPage(Number(e.target.value) - 1)}
    />
  );
});
