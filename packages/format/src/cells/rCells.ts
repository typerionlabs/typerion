/*
 * Constants.
 */

/** The type of a name an R cell shares that only R cells can read, such as a function or a model. */
export const R_ONLY = 'R';

const ROXYGEN_LINE_PATTERN = /^\s*#'/;

/** The roxygen tag that shares a definition with other cells, as an R package's author marks one. */
const EXPORT_TAG_PATTERN = /^\s*#'\s*@export\s*$/;

const DEFINITION_PATTERN = /^([A-Za-z.][A-Za-z0-9._]*|`[^`]+`)\s*(?:<<?-|=(?!=))/;

/** The names an R cell shares: each definition whose roxygen block has `@export`. */
export function listRExports(source: string): readonly string[] {
  const names = new Set<string>();
  let isBlockTagged = false;
  for (const line of source.split('\n')) {
    if (ROXYGEN_LINE_PATTERN.test(line)) {
      isBlockTagged = isBlockTagged || EXPORT_TAG_PATTERN.test(line);
      continue;
    }
    const name = DEFINITION_PATTERN.exec(line)?.[1];
    if (isBlockTagged && name !== undefined) {
      names.add(name.replaceAll('`', ''));
    }
    isBlockTagged = false;
  }
  return [...names];
}
