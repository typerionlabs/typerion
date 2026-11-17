/*
 * The whole tables the library's records keep, apart from the records themselves, so a reader's page
 * that queries one loads only that table's file, and never a record's manifest or figures.
 */

/*
 * Constants.
 */

// Paths relative to this file, which is how a glob names what it finds.
const TABLES: Readonly<Record<string, () => Promise<string>>> = import.meta.glob<string>(
  './records/*/*/tables/*.json',
  {query: '?raw', import: 'default'}
);

/*
 * Helpers.
 */

/**
 * The whole table `hash` names in the record of `<workspace>/<name>`, as its JSON text, or `undefined`
 * for one the record doesn't hold.
 * @sideEffect Loads the table's file.
 */
export async function readLibraryRecordedTable(
  workspace: string,
  name: string,
  hash: string
): Promise<string | undefined> {
  const path = `./records/${workspace}/${name}/tables/${hash}.json`;
  // An own key alone, so a path spelled as an `Object` member finds nothing.
  return Object.hasOwn(TABLES, path) ? TABLES[path]!() : undefined;
}
