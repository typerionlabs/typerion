/*
 * Python cells as the runtime reads them. A Python cell imports another as `cell.<name>`, with the
 * name's dashes as underscores, since a Python module name can't hold a dash. A cell name holds no
 * underscore, so each module names one cell.
 */

import {computeOutOfMemorySentence} from '#/sandbox/outOfMemory.ts';

/*
 * Constants.
 */

const CELL_PACKAGE = 'cell';

/** How Python says it ran out of memory: a bare `MemoryError`, which names no limit and no remedy. */
const OUT_OF_MEMORY_PATTERN = /^MemoryError\b/m;

/** The most a desktop browser gave Python, measured on 2026-11-03. */
const OUT_OF_MEMORY_SENTENCE = computeOutOfMemorySentence('Python', 4, 'Work on less data at once.');

/*
 * Helpers.
 */

/** The module Python imports a cell as: `fetch-users` is `cell.fetch_users`. */
export function computePythonModulePath(cellName: string): string {
  return `${CELL_PACKAGE}.${cellName.replaceAll('-', '_')}`;
}

/** `error`, led by a sentence that says what to do when Python ran out of memory. */
export function describeOutOfMemory(error: string): string {
  return OUT_OF_MEMORY_PATTERN.test(error) ? `${OUT_OF_MEMORY_SENTENCE}\n\n${error}` : error;
}
