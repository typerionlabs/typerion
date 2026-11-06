/*
 * R cells as the runtime reads them. An R cell reads another's names as `cell.<name>::x`, R's own way
 * to name something from a package, with the name's dashes as underscores, as Python's `cell.<name>`
 * has them. A cell name holds no underscore, so each namespace names one cell.
 */

/*
 * Constants.
 */

const CELL_PREFIX = 'cell.';

/** `cell.<module>::` or `cell.<module>:::`, the one way an R cell reads another. */
const CELL_READ_PATTERN = /(?<![\w.])cell\.([a-z][a-z0-9_]*):::?/g;

/** A string, `"…"` or `'…'`, or a comment, `#…` to the line's end. */
const STRING_OR_COMMENT_PATTERN = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[^\n]*/g;

/** How much of the code before a string `isKept` is shown, which is enough to name the call it's in. */
const KEPT_CONTEXT_LENGTH = 64;

/** How R says it ran out of memory, which names no limit and no remedy. */
const OUT_OF_MEMORY_PATTERN =
  /cannot allocate vector of (?:size|length)|vector memory (?:exhausted|limit reached)|vector size specified is too large/;

/** The most a desktop browser gave R, measured on 2026-11-03. A phone gives less, so "at most". */
const OUT_OF_MEMORY_SENTENCE =
  'R ran out of memory: a browser gives it 2 GB at most. Work on less data at once.';

/*
 * Helpers.
 */

/** The namespace R reads a cell as: `fetch-users` is `cell.fetch_users`. */
export function computeRNamespace(cellName: string): string {
  return `${CELL_PREFIX}${cellName.replaceAll('-', '_')}`;
}

/** The cells an R cell reads, by name, each once, in the order it first reads them. */
export function listRCellImports(source: string): readonly string[] {
  const code = blankStringsAndComments(source);
  const names = [...code.matchAll(CELL_READ_PATTERN)].flatMap(match =>
    match[1] === undefined ? [] : [match[1].replaceAll('_', '-')]
  );
  return [...new Set(names)];
}

/**
 * `source` with each string and comment blanked to spaces, so what reads as code there is code, and
 * every place stays where it was. A string `isKept` is given the code just before, which it can keep.
 */
export function blankStringsAndComments(
  source: string,
  isKept: (before: string) => boolean = () => false
): string {
  return source.replace(STRING_OR_COMMENT_PATTERN, (match, offset: number) => {
    const isString = !match.startsWith('#');
    const before = source.slice(Math.max(0, offset - KEPT_CONTEXT_LENGTH), offset);
    return isString && isKept(before) ? match : ' '.repeat(match.length);
  });
}

/** `error`, led by a sentence that says what to do when R ran out of memory. */
export function describeROutOfMemory(error: string): string {
  return OUT_OF_MEMORY_PATTERN.test(error) ? `${OUT_OF_MEMORY_SENTENCE}\n\n${error}` : error;
}
