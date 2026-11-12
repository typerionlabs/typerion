import type {SheetProps} from '#/Sheet.tsx';

/*
 * Constants.
 */

/** How far out the sheet still is, as a share of its width, while it counts as half in. */
const HALF_IN = 0.5;

/*
 * Helpers.
 */

export function checkIsFlush(sheetContent: Element, side: SheetProps['side'] = 'start'): boolean {
  const box = sheetContent.getBoundingClientRect();
  return side === 'start' ? Math.abs(box.left) < 1 : Math.abs(box.right - window.innerWidth) < 1;
}

/** Whether the sheet is part way in, its edge still well short of where its far side rests. */
export function checkIsHalfIn(sheetContent: Element, side: SheetProps['side'] = 'start'): boolean {
  const box = sheetContent.getBoundingClientRect();
  const outside = side === 'start' ? -box.left : box.right - window.innerWidth;
  return outside > HALF_IN * box.width && outside < box.width;
}

/**
 * Scrolls the sheet's track until none of the sheet is on screen, as a scroll no reader started can.
 * @sideEffect Scrolls the sheet's track.
 */
export function pushOffScreen(sheetContent: Element): void {
  const track = sheetContent.closest('[data-sheet-scroll]');
  if (track === null) {
    throw new Error('A sheet slides on its own scrolling track.');
  }
  for (const left of [0, track.scrollWidth]) {
    track.scrollLeft = left;
    const box = sheetContent.getBoundingClientRect();
    if (box.right <= 0 || box.left >= window.innerWidth) {
      return;
    }
  }
  throw new Error('No scroll of the track takes the sheet off screen.');
}
