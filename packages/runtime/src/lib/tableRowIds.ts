/*
 * A table row's identity, which a selection holds. The runtime computes it from the row's whole text,
 * and sends each page's identities with the page, since the text a page shows may be cut. With a key
 * column, a row is its key's text. Without one, it is every cell's text, so two rows that read the same
 * are one row to a selection.
 */

import {MAX_ROW_ID_LENGTH} from '#/schemas/tables.ts';
import type {TableColumn} from '#/schemas/tables.ts';

/*
 * Constants.
 */

/** Two seeds give two independent 53-bit hashes, so two long rows never share an identity in practice. */
const HASH_SEEDS = [0x9e3779b9, 0x85ebca6b] as const;

const HASH_PREFIX = 'hash:';

/*
 * Helpers.
 */

/** Where the key column sits among the columns, or `undefined` with no key or no such column. */
export function computeKeyIndex(
  columns: readonly TableColumn[],
  key: string | undefined
): number | undefined {
  if (key === undefined) {
    return undefined;
  }
  const index = columns.findIndex(column => column.name === key);
  return index === -1 ? undefined : index;
}

/**
 * A missing value reads as empty, so a row has one identity wherever it comes from. An identity past
 * its cap is a hash of it, with its length, so every message that names rows stays small.
 */
export function computeRowId(row: readonly (string | undefined)[], keyIndex: number | undefined): string {
  const identity =
    keyIndex === undefined ? JSON.stringify(row.map(text => text ?? '')) : (row[keyIndex] ?? '');
  if (identity.length <= MAX_ROW_ID_LENGTH) {
    return identity;
  }
  const hashes = HASH_SEEDS.map(seed => computeHash(identity, seed).toString(36));
  return `${HASH_PREFIX}${hashes.join('')}:${identity.length}`;
}

/** cyrb53, a fast 53-bit string hash. */
function computeHash(text: string, seed: number): number {
  // `let` for the two running halves, mixed by each code unit in turn.
  let first = 0xdeadbeef ^ seed;
  let second = 0x41c6ce57 ^ seed;
  for (let at = 0; at < text.length; at += 1) {
    const unit = text.charCodeAt(at);
    first = Math.imul(first ^ unit, 2654435761);
    second = Math.imul(second ^ unit, 1597334677);
  }
  first = Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909);
  second = Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909);
  return 4294967296 * (2097151 & second) + (first >>> 0);
}
