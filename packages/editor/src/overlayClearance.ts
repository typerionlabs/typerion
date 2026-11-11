/*
 * What lies over the page where a scroll into view can't see it: the page's bar, and Vim's
 * mode bar while it shows. Something brought into view by a key scrolls on until it clears both.
 */

import {VIM_MODE_BAR_ATTRIBUTE} from '#/keyBindings.ts';

/*
 * Constants.
 */

/** The page's bar, which stays at the top of the page. */
const PAGE_BAR_SELECTOR = '[data-page-bar]';

/** Vim's mode bar while it shows. */
const VIM_MODE_BAR_SELECTOR = `[${VIM_MODE_BAR_ATTRIBUTE}]:not([hidden])`;

/**
 * The floating controls' gap token's CSS variable, so a scroll clears an overlay by the same gap. The
 * scroll needs it in pixels, so it's read live.
 */
export const OVERLAY_GAP_VARIABLE = '--ty-spacing-floating-gap';

/*
 * Helpers.
 */

/**
 * @sideEffect Scrolls the window so `box`, in window
 * coordinates, sits between the page's bar and the mode bar.
 */
export function scrollClearOfOverlays(document: Document, box: {top: number; bottom: number}): void {
  const window = document.defaultView;
  if (window === null) {
    return;
  }
  const style = window.getComputedStyle(document.documentElement);
  const gapValue = style.getPropertyValue(OVERLAY_GAP_VARIABLE).trim();
  if (gapValue === '') {
    throw new Error(`The page defines no ${OVERLAY_GAP_VARIABLE}, so a scroll can't clear its overlays.`);
  }
  const gap = Number.parseFloat(gapValue) * Number.parseFloat(style.fontSize);
  const barBottom = document.querySelector(PAGE_BAR_SELECTOR)?.getBoundingClientRect().bottom ?? 0;
  const top = Math.max(barBottom, 0) + gap;
  const barTop =
    document.querySelector(VIM_MODE_BAR_SELECTOR)?.getBoundingClientRect().top ?? window.innerHeight;
  const bottom = barTop - gap;
  if (box.top < top) {
    window.scrollBy(0, box.top - top);
    return;
  }
  if (box.bottom > bottom) {
    window.scrollBy(0, box.bottom - bottom);
  }
}
