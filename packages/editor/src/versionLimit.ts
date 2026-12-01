/*
 * Constants.
 */

export const MAX_NOTEBOOK_VERSIONS = 25;
/** A browser keeps twice a server's history, since its versions cost only that device's storage. */
export const BROWSER_NOTEBOOK_VERSIONS = 50;
export const DENSE_VERSION_COUNT = 8;

// The oldest and newest own-work anchors can both sit outside the dense tail.
const MIN_NOTEBOOK_VERSIONS = DENSE_VERSION_COUNT + 2;

/*
 * Helpers.
 */

export function assertNotebookVersionLimit(limit: number): void {
  if (!Number.isSafeInteger(limit) || limit < MIN_NOTEBOOK_VERSIONS) {
    throw new RangeError('The notebook version limit must be a safe integer of at least 10.');
  }
}
