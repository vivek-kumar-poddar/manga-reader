import { useProfileValue, writeProfile } from '../profilePreferences';

export const shortcutsKey = 'manga-reader:keyboard-shortcuts';
export const shortcutActions = {
  left: 'Turn left or open previous chapter',
  right: 'Turn right or open next chapter',
  previousChapter: 'Open previous chapter',
  nextChapter: 'Open next chapter',
  autoplay: 'Start or pause autoplay',
  bookmark: 'Toggle page bookmark',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  resetZoom: 'Reset zoom',
} as const;
export type ShortcutAction = keyof typeof shortcutActions;
type Bindings = Partial<Record<ShortcutAction, string>>;
const empty: Bindings = {};
const defaults: Bindings = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  autoplay: 'Space',
  bookmark: 'KeyB',
};
const punctuation = {
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '−',
  Equal: '=',
  Comma: ',',
  Period: '.',
};

export function shortcutCode(
  event: Pick<KeyboardEvent, 'code' | 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey'>,
) {
  if (event.altKey || event.shiftKey || event.metaKey || event.ctrlKey) return;
  const code = event.code;
  if (
    /^(Key[A-Z]|Digit\d|Arrow(?:Left|Right|Up|Down)|Space)$/.test(code) ||
    Object.hasOwn(punctuation, code)
  )
    return code;
}

export function describeShortcut(code?: string) {
  return (
    punctuation[code as keyof typeof punctuation] ??
    code?.replace(/^(Key|Digit)/, '').replace('Arrow', 'Arrow ') ??
    'Unassigned'
  );
}

export function useReaderBindings() {
  const custom = useProfileValue(shortcutsKey, empty);
  return { ...defaults, ...custom };
}

export function saveReaderBindings(bindings?: Bindings) {
  writeProfile(shortcutsKey, bindings);
}
