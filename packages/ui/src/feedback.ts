// `react-aria`'s public entry doesn't export its announcer. This package is React Aria's public way in,
// and re-exports that same announcer, so the page keeps one live region.
import {announce as announceLive} from '@react-aria/live-announcer';

/*
 * Constants.
 */

/** Keeps copy confirmations visible for the same brief interval. */
export const COPY_CONFIRMATION_MS = 2000;

/*
 * Helpers.
 */

/**
 * Speaks `message` to screen readers without showing it, once the reader pauses, through the one live
 * region React Aria's own components use. For something worth hearing that nothing on screen says.
 * @sideEffect Writes the page's shared live region.
 */
export function announce(message: string): void {
  announceLive(message, 'polite');
}
