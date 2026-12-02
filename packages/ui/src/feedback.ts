// `react-aria`'s public entry doesn't export its announcer. This package is React Aria's public way in,
// and re-exports that same announcer, so the page keeps one live region.
import {announce as announceLive, clearAnnouncer} from '@react-aria/live-announcer';

/*
 * Constants.
 */

/** Keeps copy confirmations visible for the same brief interval. */
export const COPY_CONFIRMATION_MS = 2000;

/** Safari needs the empty live region to paint before its first message. */
const FIRST_ANNOUNCEMENT_DELAY_MS = 100;

const announcementState: {
  phase: 'cold' | 'warming' | 'ready';
  pending: readonly string[];
} = {phase: 'cold', pending: []};

/*
 * Helpers.
 */

/**
 * Speaks `message` to screen readers without showing it, once the reader pauses, through the one live
 * region React Aria's own components use. For something worth hearing that nothing on screen says.
 * @sideEffect Writes the page's shared live region.
 */
export function announce(message: string): void {
  if (announcementState.phase === 'ready') {
    announceLive(message, 'polite');
    return;
  }
  announcementState.pending = [...announcementState.pending, message];
  if (announcementState.phase === 'cold') {
    announcementState.phase = 'warming';
    // Own the first delay so clearing speech also cancels messages not yet added to the DOM.
    announceLive('', 'polite');
    setTimeout(flushAnnouncements, FIRST_ANNOUNCEMENT_DELAY_MS);
  }
}

/** @sideEffect Drops superseded polite messages from the shared live region. */
export function clearAnnouncements(): void {
  announcementState.pending = [];
  clearAnnouncer('polite');
}

/** @sideEffect Publishes uncancelled messages after the shared region has painted. */
function flushAnnouncements(): void {
  announcementState.phase = 'ready';
  const pending = announcementState.pending;
  announcementState.pending = [];
  for (const message of pending) {
    announceLive(message, 'polite');
  }
}
