/*
 * R cells as the runtime reads them. An R cell reads another's names as `cell.<name>::x`, R's own way
 * to name something from a package, with the name's dashes as underscores, as Python's `cell.<name>`
 * has them. A cell name holds no underscore, so each namespace names one cell.
 */

import {computeOutOfMemorySentence} from '#/sandbox/outOfMemory.ts';

/*
 * Constants.
 */

const CELL_PREFIX = 'cell.';

/** How R says it ran out of memory, which names no limit and no remedy. */
const OUT_OF_MEMORY_PATTERN =
  /cannot allocate vector of (?:size|length)|vector memory (?:exhausted|limit reached)|vector size specified is too large/;

/** The most a desktop browser gave R, measured on 2026-11-03. */
const OUT_OF_MEMORY_SENTENCE = computeOutOfMemorySentence('R', 2, 'Work on less data at once.');

/*
 * Helpers.
 */

/** The namespace R reads a cell as: `fetch-users` is `cell.fetch_users`. */
export function computeRNamespace(cellName: string): string {
  return `${CELL_PREFIX}${cellName.replaceAll('-', '_')}`;
}

/** `error`, led by a sentence that says what to do when R ran out of memory. */
export function describeROutOfMemory(error: string): string {
  return OUT_OF_MEMORY_PATTERN.test(error) ? `${OUT_OF_MEMORY_SENTENCE}\n\n${error}` : error;
}
