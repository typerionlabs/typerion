/*
 * Cell names: what `cell:<name>` and its spellings in each language refer to, and the edits that keep
 * every cell's reads pointing at a cell whose name changes.
 */

/*
 * Constants.
 */

/** Names double as file names and import specifiers, so they keep to a safe, readable alphabet. */
const CELL_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

const MAX_CELL_NAME_LENGTH = 64;

const DEFAULT_NAME_PREFIX = 'cell-';

const DEFAULT_NAME_PATTERN = /^cell-(\d+)$/;

/*
 * Helpers.
 */

/**
 * A name as typed, kept to characters a name can hold: lowercase, with spaces and underscores as dashes,
 * and anything else dropped. What that can't fix, such as a leading digit, `validateCellName` explains.
 */
export function normalizeCellNameInput(typed: string): string {
  return typed
    .toLowerCase()
    .replaceAll(/[\s_]+/g, '-')
    .replaceAll(/[^a-z0-9-]/g, '');
}

/** Why `name` can't name a cell, or `undefined` when it can. `currentName` is the cell's own. */
export function validateCellName(
  name: string,
  existingNames: readonly string[],
  currentName: string | undefined
): string | undefined {
  if (name.length === 0) {
    return 'A cell needs a name.';
  }
  if (!CELL_NAME_PATTERN.test(name)) {
    return 'Use lowercase letters, digits and dashes, starting with a letter.';
  }
  if (name.length > MAX_CELL_NAME_LENGTH) {
    return `A cell name can be at most ${MAX_CELL_NAME_LENGTH} characters.`;
  }
  if (name !== currentName && existingNames.includes(name)) {
    return `Another cell is already named ${name}.`;
  }
  return undefined;
}

/**
 * A new cell's name, one past every default name in use or issued on this page. `undefined` means the
 * next number cannot fit within the cell-name limit.
 */
export function computeNextCellName(
  existingNames: readonly string[],
  highestIssued: string
): string | undefined {
  const highest = existingNames.reduce((issued, name) => {
    const number = parseDefaultNameNumber(name);
    return number > issued ? number : issued;
  }, BigInt(highestIssued));
  const name = `${DEFAULT_NAME_PREFIX}${highest + 1n}`;
  return name.length > MAX_CELL_NAME_LENGTH ? undefined : name;
}

/** The exact decimal number in a default name, or `"0"` for an author's custom name. */
export function readDefaultNameNumber(name: string): string {
  return parseDefaultNameNumber(name).toString();
}

function parseDefaultNameNumber(name: string): bigint {
  return BigInt(DEFAULT_NAME_PATTERN.exec(name)?.[1] ?? '0');
}
