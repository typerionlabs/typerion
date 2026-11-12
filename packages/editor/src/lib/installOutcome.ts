/*
 * Constants.
 */

/**
 * How long a page whose install failed partway waits for its rebuild before it says so anyway. A rebuild
 * takes about a quarter second next to its store, so this is for a slow connection, never the usual case.
 */
export const INSTALL_OUTCOME_MS = 2000;

/*
 * Helpers.
 */

/**
 * Calls `onTimeout` once `INSTALL_OUTCOME_MS` has passed, unless the returned function cancels it first.
 * @sideEffect Sets a timer.
 */
export function waitForInstallOutcome(onTimeout: () => void): () => void {
  const timer = setTimeout(onTimeout, INSTALL_OUTCOME_MS);
  return () => clearTimeout(timer);
}
