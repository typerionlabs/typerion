/*
 * The recorded first render of each library notebook, as `tools/library-builds` wrote it: a manifest per
 * article and its figures. Each file loads alone, so an article reads only its own record. Its whole
 * tables load apart, in `recordedTables.ts`. The library holds them as stored. Read a record with
 * `readRecordedView` against the identity of the page that shows it, which refuses a record of other
 * source or other frames.
 */

/*
 * Types.
 */

type LoadText = () => Promise<string>;

/*
 * Constants.
 */

// Paths relative to this file, which is how a glob names what it finds.
const MANIFESTS: Readonly<Record<string, LoadText>> = import.meta.glob<string>('./records/*/*.record.json', {
  query: '?raw',
  import: 'default'
});

const FIGURES: Readonly<Record<string, LoadText>> = import.meta.glob<string>('./records/*/*/figures/*.json', {
  query: '?raw',
  import: 'default'
});

/*
 * Helpers.
 */

/**
 * The record of the library notebook at `<workspace>/<name>`, or `undefined` for a notebook the library
 * keeps no record of.
 * @sideEffect Loads the record's manifest.
 */
export async function readLibraryRecord(
  workspace: string,
  name: string
): Promise<
  | {
      readonly stored: unknown;
      /** The figure file by its hash, or `undefined` for one the record doesn't hold. */
      readonly readFigure: (hash: string) => Promise<string | undefined>;
    }
  | undefined
> {
  const text = await readFile(MANIFESTS, `./records/${workspace}/${name}.record.json`);
  if (text === undefined) {
    return undefined;
  }
  return {
    stored: JSON.parse(text) as unknown,
    readFigure: hash => readFile(FIGURES, `./records/${workspace}/${name}/figures/${hash}.json`)
  };
}

/** @sideEffect Loads the file at `path`, when `files` holds one there. */
async function readFile(
  files: Readonly<Record<string, LoadText>>,
  path: string
): Promise<string | undefined> {
  // An own key alone, so a path spelled as an `Object` member finds nothing.
  return Object.hasOwn(files, path) ? files[path]!() : undefined;
}
