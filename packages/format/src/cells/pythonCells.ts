/*
 * Constants.
 */

/** `__all__ = [` or `(` at the start of a line: the one way a Python cell shares names. */
const ALL_OPENER_PATTERN = /^__all__\s*=\s*[[(]/m;

const ALL_CLOSER_PATTERN = /[\])]/;

const QUOTED_NAME_PATTERN = /['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g;

/** What may follow a plain `__all__`'s closer on its line: room, then perhaps a comment. */
const PLAIN_TAIL_PATTERN = /^[ \t]*(?:#.*)?$/;

/** One item of a plain `__all__`: a name in matching quotes, and room around it. */
const PLAIN_ITEM_PATTERN = /^(\s*)(['"])([A-Za-z_][A-Za-z0-9_]*)\2\s*$/;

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

/**
 * Where `__all__` lists `name`, inside its quotes, when `__all__` is a plain list or tuple of quoted
 * names that lists it once. Anything else, such as a comment, a sum or a repeat, has no single place.
 */
export function findPythonExportName(source: string, name: string): {from: number; to: number} | undefined {
  const opener = ALL_OPENER_PATTERN.exec(source);
  if (opener === null) {
    return undefined;
  }
  const bodyStart = opener.index + opener[0].length;
  const end = source.slice(bodyStart).search(ALL_CLOSER_PATTERN);
  if (end === -1) {
    return undefined;
  }
  const tail = source.slice(bodyStart + end + 1).split('\n', 1)[0] ?? '';
  if (!PLAIN_TAIL_PATTERN.test(tail)) {
    return undefined;
  }
  const places: {item: string; itemStart: number; match: RegExpExecArray | null}[] = [];
  let itemStart = bodyStart;
  // A running offset keeps a long `__all__` linear.
  for (const item of source.slice(bodyStart, bodyStart + end).split(',')) {
    places.push({item, itemStart, match: PLAIN_ITEM_PATTERN.exec(item)});
    itemStart += item.length + 1;
  }
  const isPlain = places.every(
    ({item, match}, index) => match !== null || (index === places.length - 1 && item.trim() === '')
  );
  const named = places.filter(({match}) => match?.[3] === name);
  const [only] = named;
  if (!isPlain || named.length !== 1 || only?.match === null || only === undefined) {
    return undefined;
  }
  const from = only.itemStart + (only.match[1]?.length ?? 0) + 1;
  return {from, to: from + name.length};
}
