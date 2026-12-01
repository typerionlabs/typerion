import {SHORTCUTS} from '#/shortcuts.ts';

/*
 * Constants.
 */

/** Switches the notebook between Edit and Preview. */
export const MODE_HOTKEY = SHORTCUTS.mode.keys[0];

/** A modal's dialog while it enters. A popover, which never covers the page, always has a placement. */
const ENTERING_MODAL = '[data-entering]:not([data-placement]) [role="dialog"]';

/*
 * Helpers.
 */

/**
 * Whether a modal dialog covers the page, as React Aria hides everything outside one. A key that acts on
 * the notebook behind it waits until it closes. A modal still sliding in counts too: React Aria hides the
 * page only once the slide ends, and would hide anything a key opened meanwhile along with it.
 */
export function checkIsPageCovered(): boolean {
  const main = document.querySelector('main');
  if (main !== null && main.closest('[aria-hidden="true"], [inert]') !== null) {
    return true;
  }
  return document.querySelector(ENTERING_MODAL) !== null;
}
