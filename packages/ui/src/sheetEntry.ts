import {createContext, useContext} from 'react';

/*
 * Constants.
 */

/**
 * React Aria puts the page behind a sheet out of reach only once the sheet has slid in. An overlay
 * opened from inside the sheet before then is put out of reach with the page, shown but dead, and its
 * focus drops. So an overlay inside a sheet opens once the slide has ended, above the sheet. Outside a
 * sheet it opens at once.
 */
export const SheetEntryContext = createContext<(run: () => void) => () => void>(runAtOnce);

/*
 * Hooks.
 */

/** Returns what runs a function once the enclosing sheet has slid in, and returns what cancels the wait. */
export function useWhenSheetEntered(): (run: () => void) => () => void {
  return useContext(SheetEntryContext);
}

/*
 * Helpers.
 */

function runAtOnce(run: () => void): () => void {
  run();
  return cancelNothing;
}

function cancelNothing(): void {}
