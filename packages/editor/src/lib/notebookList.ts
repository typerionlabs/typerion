/*
 * Constants.
 */

/** The prefix of every notebook list's query, which anything reading a listed notebook filters by. */
export const NOTEBOOKS_QUERY_KEY = ['notebooks'] as const;

/*
 * Helpers.
 */

/** Narrows an owner-bound cache envelope before its notebook summaries are checked. */
export function isOwnedNotebookListCache(
  value: unknown,
  ownerKey: string
): value is {readonly entries: readonly unknown[]} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'ownerKey' in value &&
    value.ownerKey === ownerKey &&
    'entries' in value &&
    Array.isArray(value.entries)
  );
}
