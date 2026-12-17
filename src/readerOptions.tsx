import type { Settings } from './model';
import { playbackSpeedPresets } from './playbackSettings';

const fittingChoices: [Settings['layout'], string][] = [
  ['max', 'Max-width'],
  ['width', 'Respect width'],
  ['height', 'Respect height'],
  ['auto', 'Auto'],
];

export const pageFittingOptions = fittingChoices.map(([value, label]) => (
  <option key={value} value={value}>
    {label}
  </option>
));

export const maxWidthOptions = [920, 1024, 1280, 0].map((width) => (
  <option key={width} value={width}>
    {width ? width + ' px' : 'Full width'}
  </option>
));

export function readingModeOptions(scrollLabel: string) {
  const choices: [Settings['mode'], string][] = [
    ['continuous', scrollLabel],
    ['single', 'Single page'],
  ];
  return choices.map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));
}

export function playbackSpeedOptions(unit: 's' | ' seconds') {
  return [
    ...playbackSpeedPresets.map((seconds) => (
      <option key={seconds} value={seconds}>
        {seconds}
        {unit}
      </option>
    )),
    <option key="custom" value="custom">
      Custom
    </option>,
  ];
}

export const resumeDelayOptions = [1, 1.8, 3, 5, 10].map((seconds) => (
  <option key={seconds} value={seconds}>
    {seconds} seconds
  </option>
));

export const directionOptions = [
  <option key="ltr" value="ltr">
    Left to right
  </option>,
  <option key="rtl" value="rtl">
    Right to left
  </option>,
];
