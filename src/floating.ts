import {
  autoUpdate,
  computePosition,
  flip,
  shift,
  size,
  offset,
  type Placement,
} from '@floating-ui/dom';

export function popupPadding() {
  return {
    top: 10 + (document.querySelector('.desktop-titlebar')?.clientHeight ?? 0),
    right: 10,
    bottom: 10,
    left: 10,
  };
}

export function anchorPanel(
  trigger: Element,
  panel: HTMLElement,
  placement: Placement,
  onPlaced?: () => void,
) {
  const padding = popupPadding();
  let revision = 0;
  panel.style.visibility = 'hidden';
  const stop = autoUpdate(trigger, panel, () => {
    const ticket = ++revision;
    void computePosition(trigger, panel, {
      placement,
      strategy: 'fixed',
      middleware: [
        offset(7),
        flip({ padding }),
        shift({ padding }),
        size({
          padding,
          apply({ availableWidth, availableHeight }) {
            if (ticket !== revision) return;
            panel.style.maxWidth = Math.max(0, availableWidth) + 'px';
            panel.style.maxHeight = Math.max(0, availableHeight) + 'px';
          },
        }),
      ],
    }).then(({ x, y }) => {
      if (ticket !== revision) return;
      Object.assign(panel.style, { left: x + 'px', top: y + 'px', visibility: 'visible' });
      onPlaced?.();
      onPlaced = undefined;
    });
  });
  return () => {
    revision++;
    stop();
    panel.style.visibility = 'hidden';
  };
}

export function anchorDetails(details: HTMLDetailsElement | null) {
  if (!details) return;
  const trigger = details.querySelector('summary')!;
  const panel = details.querySelector<HTMLElement>('.bar-popover-panel')!;
  let release: (() => void) | undefined;
  const toggle = () => {
    release?.();
    release = details.open ? anchorPanel(trigger, panel, 'top-start') : undefined;
  };
  details.addEventListener('toggle', toggle);
  return () => {
    release?.();
    details.removeEventListener('toggle', toggle);
  };
}
