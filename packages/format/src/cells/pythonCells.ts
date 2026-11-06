/*
 * Constants.
 */

/** `__all__ = [` or `(` at the start of a line: the one way a Python cell shares names. */
const ALL_OPENER_PATTERN = /^__all__\s*=\s*[[(]/m;

const ALL_CLOSER_PATTERN = /[\])]/;

const QUOTED_NAME_PATTERN = /['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g;

/**
 * The names a Python cell shares: those its first `__all__` lists, in order. No `__all__`, or one never
 * closed, shares nothing.
 */
export function listPythonExports(source: string): readonly string[] {
  const opener = ALL_OPENER_PATTERN.exec(source);
  if (opener === null) {
    return [];
  }
  const rest = source.slice(opener.index + opener[0].length);
  const end = rest.search(ALL_CLOSER_PATTERN);
  if (end === -1) {
    return [];
  }
  return [...rest.slice(0, end).matchAll(QUOTED_NAME_PATTERN)].flatMap(match =>
    match[1] === undefined ? [] : [match[1]]
  );
}
