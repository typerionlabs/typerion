import type {HotkeyChord} from '@tanstack/react-hotkeys';

/*
 * Constants.
 */

/** Switches the notebook between Edit and Preview. */
export const MODE_HOTKEY = 'Mod+E' satisfies HotkeyChord;

/*
 * Helpers.
 */

/**
 * Whether a modal dialog covers the page, as React Aria hides everything outside one. A key that acts on
 * the notebook behind it waits until it closes.
 */
export function checkIsPageCovered(): boolean {
  const main = document.querySelector('main');
  return main !== null && main.closest('[aria-hidden="true"], [inert]') !== null;
}
