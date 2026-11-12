/*
 * Constants.
 */

/** The type of a name an R cell shares that only R cells can read, such as a function or a model. */
export const R_ONLY = 'R';

/**
 * How a cell of each language shares a name, as an R cell that reads a name it doesn't share is told.
 * The R runtime's own note says the same, so a check and a run word it alike.
 */
export const SHARE_HINTS = {
  typescript: 'Export a name from that cell to share it.',
  python: "Add a name to that cell's __all__ to share it.",
  r: "Mark a name #' @export in that cell to share it."
} as const;

const ROXYGEN_LINE_PATTERN = /^\s*#'/;

/** The roxygen tag that shares a definition with other cells, as an R package's author marks one. */
const EXPORT_TAG_PATTERN = /^\s*#'\s*@export\s*$/;

const DEFINITION_PATTERN = /^([A-Za-z.][A-Za-z0-9._]*|`[^`]+`)\s*(?:<<?-|=(?!=))/;

/** The names an R cell shares: each definition whose roxygen block has `@export`. */
export function listRExports(source: string): readonly string[] {
  const names = new Set<string>();
  scanRExports(source, name => names.add(name));
  return [...names];
}

/** Authored exported-name tokens at UTF-16 offsets, without enclosing backticks. */
export function listRExportPositions(
  source: string
): ReadonlyMap<string, {readonly from: number; readonly to: number}> {
  const positions = new Map<string, {readonly from: number; readonly to: number}>();
  scanRExports(source, (name, from, to) => {
    if (!positions.has(name)) {
      positions.set(name, {from, to});
    }
  });
  return positions;
}

/*
 * Helpers.
 */

function scanRExports(source: string, visit: (name: string, from: number, to: number) => void): void {
  let offset = 0;
  let isBlockTagged = false;
  for (const line of source.split('\n')) {
    const from = offset;
    offset += line.length + 1;
    if (ROXYGEN_LINE_PATTERN.test(line)) {
      isBlockTagged = isBlockTagged || EXPORT_TAG_PATTERN.test(line);
      continue;
    }
    const name = DEFINITION_PATTERN.exec(line)?.[1];
    if (isBlockTagged && name !== undefined) {
      const isBacktickName = name.startsWith('`');
      visit(
        name.replaceAll('`', ''),
        from + (isBacktickName ? 1 : 0),
        from + name.length - (isBacktickName ? 1 : 0)
      );
    }
    isBlockTagged = false;
  }
}
