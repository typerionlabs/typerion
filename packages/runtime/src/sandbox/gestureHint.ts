/*
 * The hint a reader sees when they try a gesture the page keeps, such as a plain wheel over a model
 * that zooms only with Ctrl or ⌘: its words, its look, and how long it shows.
 */

import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';
import {PALETTE} from '@typerionlabs/ui/palette';

import {PRESS_SLOP} from '#/sandbox/display/chartPicking.ts';

/*
 * Constants.
 */

/** How long a gesture's hint shows. */
const HINT_MS = 1500;

/**
 * The hint's look, in the same palette and type as a chart's hover details. It wraps rather than run
 * past a narrow frame, with room at both sides.
 */
export const GESTURE_HINT_CSS = `
[data-gesture-hint] {
  position: absolute; left: 50%; top: 50%; translate: -50% -50%; pointer-events: none; z-index: 3;
  box-sizing: border-box; max-width: calc(100% - 24px); width: max-content; text-align: center;
  padding: 6px 12px; border-radius: 999px; font: 0.875rem/1.4 system-ui, sans-serif;
  color: light-dark(${PALETTE.light.text}, ${PALETTE.dark.text});
  background: light-dark(${PALETTE.light.surface}, ${PALETTE.dark.surface});
  border: 1px solid light-dark(${PALETTE.light.border}, ${PALETTE.dark.border});
  opacity: 0; transition: opacity 150ms;
}
[data-gesture-hint][data-shown] { opacity: 1; }
@media (prefers-reduced-motion: reduce) { [data-gesture-hint] { transition: none; } }
`;

/*
 * Helpers.
 */

/** What a plain wheel over something that zooms is told, with the modifier the reader's keyboard has. */
export function computeWheelHint(thing: 'chart' | 'model'): string {
  return `Use ${readKeyboardPlatform() === 'mac' ? '⌘' : 'Ctrl'} + scroll to zoom the ${thing}`;
}

/**
 * A hint over `container`, said to a screen reader as it shows, which a later hint replaces. With
 * `readCenter`, the hint sits on that point of the window instead, for a container that holds more
 * than the gesture's target.
 * @sideEffect Adds the hint to the container. Returns how to show one.
 */
export function createGestureHint(
  container: HTMLElement,
  readCenter?: () => {readonly x: number; readonly y: number}
): (text: string) => void {
  // Not a `div`, which a view's own stylesheet often sizes.
  const hint = container.ownerDocument.createElement('span');
  hint.dataset.gestureHint = '';
  hint.setAttribute('role', 'status');
  container.append(hint);
  const timer: {current: ReturnType<typeof setTimeout> | undefined} = {current: undefined};
  return text => {
    hint.textContent = text;
    if (readCenter !== undefined) {
      const center = readCenter();
      hint.style.left = `${center.x}px`;
      hint.style.top = `${center.y}px`;
    }
    hint.dataset.shown = '';
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      delete hint.dataset.shown;
    }, HINT_MS);
  };
}

/** @sideEffect Tracks a scrolling touch and shows the chart hint once its motion passes the press slop. */
export function updateChartTouchHint(
  state: {press: {readonly x: number; readonly y: number; isHinted: boolean} | undefined},
  event: Pick<TouchEvent, 'type' | 'touches'>,
  showHint: (text: string) => void
): void {
  const touch = event.touches[0];
  if (event.type === 'touchstart') {
    state.press =
      event.touches.length === 1 ? {x: touch.clientX, y: touch.clientY, isHinted: false} : undefined;
    return;
  }
  if (event.type === 'touchcancel' || event.touches.length === 0) {
    state.press = undefined;
    return;
  }
  const press = state.press;
  if (event.type !== 'touchmove' || press === undefined || press.isHinted) {
    return;
  }
  if (Math.hypot(touch.clientX - press.x, touch.clientY - press.y) <= PRESS_SLOP) {
    return;
  }
  press.isHinted = true;
  showHint('Use two fingers to move the chart');
}
