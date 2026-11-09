/*
 * What lies over the page where a scroll into view can't see it: the page's bar, and Vim's
 * mode bar while it shows. Something brought into view by a key scrolls on until it clears both.
 */

import {VIM_MODE_BAR_ATTRIBUTE} from '#/keyBindings.ts';
import {token} from '#styled-system/tokens/index.js';

/*
 * Constants.
 */

/** The page's bar, which stays at the top of the page. */
const PAGE_BAR_SELECTOR = '[data-page-bar]';

/** Vim's mode bar while it shows. */
const VIM_MODE_BAR_SELECTOR = `[${VIM_MODE_BAR_ATTRIBUTE}]:not([hidden])`;

/** The CSS property keeps the same semantic gap as the floating controls. */
const OVERLAY_GAP_PROPERTY = token.var('spacing.floating.gap').slice('var('.length, -')'.length);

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
  const gap =
    Number.parseFloat(style.getPropertyValue(OVERLAY_GAP_PROPERTY)) * Number.parseFloat(style.fontSize);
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
