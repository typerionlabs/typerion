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

/** Kept as a variable name to avoid loading the generated token map on a reader's first paint. */
const PAGE_BAR_CLEARANCE_VARIABLE = '--ty-sizes-page-bar-clearance';
const OVERLAY_GAP_VARIABLE = '--ty-spacing-floating-gap';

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
  const {clearance, gap} = readOverlayLengths(document, window);
  const barBottom = document.querySelector(PAGE_BAR_SELECTOR)?.getBoundingClientRect().bottom;
  const top = barBottom === undefined ? gap : Math.max(clearance, barBottom + gap);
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

/**
 * Resolve calculated tokens through CSS, including the root font size.
 * @sideEffect Measures a temporary element.
 */
function readOverlayLengths(document: Document, window: Window): {clearance: number; gap: number} {
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;visibility:hidden;pointer-events:none;padding-top:var(${PAGE_BAR_CLEARANCE_VARIABLE});padding-bottom:var(${OVERLAY_GAP_VARIABLE})`;
  document.body.append(probe);
  try {
    const style = window.getComputedStyle(probe);
    const clearance = Number.parseFloat(style.paddingTop);
    const gap = Number.parseFloat(style.paddingBottom);
    if (!(clearance > 0 && gap > 0)) {
      throw new Error('The page defines no overlay clearance, so a scroll cannot clear its overlays.');
    }
    return {clearance, gap};
  } finally {
    probe.remove();
  }
}
