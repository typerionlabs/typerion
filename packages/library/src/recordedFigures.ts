/*
 * The figure files the library's records keep, apart from the records themselves, so a reader's page
 * loads each figure's file alone as the figure nears the screen, and never a record's manifest.
 */

/*
 * Constants.
 */

// Paths relative to this file, which is how a glob names what it finds.
const FIGURES: Readonly<Record<string, () => Promise<string>>> = import.meta.glob<string>(
  './records/*/*/figures/*.json',
  {query: '?raw', import: 'default'}
);

/*
 * Helpers.
 */

/**
 * The figure `hash` names in the record of `<workspace>/<name>`, as its JSON text, or `undefined` for
 * one the record doesn't hold.
 * @sideEffect Loads the figure's file.
 */
export async function readLibraryRecordedFigure(
  workspace: string,
  name: string,
  hash: string
): Promise<string | undefined> {
  const path = `./records/${workspace}/${name}/figures/${hash}.json`;
  // An own key alone, so a path spelled as an `Object` member finds nothing.
  return Object.hasOwn(FIGURES, path) ? FIGURES[path]!() : undefined;
}
