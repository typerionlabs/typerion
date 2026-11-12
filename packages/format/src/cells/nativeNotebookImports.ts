import {blankRStringsAndComments, listPythonCellImports, listRCellImports} from '#/cells/cellImports.ts';
import {checkIsNodeSpecifier} from '#/cells/nodeSpecifier.ts';

/*
 * Types.
 */

/** A notebook a Python or R cell imports, by its address, where the cell spells it. */
export type NativeNotebookImport = {
  /** The address, as a TypeScript cell writes it, such as `typerion:@milo/forecasts`. */
  readonly specifier: string;
  /** The path as the cell wrote it, such as `typerion.handle.milo.forecasts`. */
  readonly path: string;
  readonly from: number;
  readonly to: number;
};

/*
 * Constants.
 */

/**
 * Workspaces a library notebook can't live in: `handle` holds people's notebooks, and the rest are the
 * built-in modules a cell imports from `typerion` itself.
 */
export const RESERVED_WORKSPACES: ReadonlySet<string> = new Set([
  'handle',
  'signal',
  'input',
  'text',
  'sql',
  'view',
  'react'
]);

const PREFIX = 'typerion';

const HANDLE = 'handle';

/** A part of a path: a workspace, handle or name, with `_` where its address has `-`. */
const PART = '[a-z][a-z0-9_]*';

/**
 * `from typerion.<path> import` or `import typerion.<path>`, at the start of a line, with the path. As
 * for a cell's import, a line inside a triple-quoted string that reads so is taken as one.
 */
const PYTHON_IMPORT_PATTERN = new RegExp(
  `^([ \\t]*(?:from|import)[ \\t]+)(${PREFIX}(?:\\.${PART}){2,3})(?=[ \\t]+(?:import|as)\\b|[ \\t]*(?:#|$))`,
  'gm'
);

/** `typerion.<path>::` or `:::`, the way an R cell reads another notebook. */
const R_READ_PATTERN = new RegExp(`(?<![\\w.])(${PREFIX}(?:\\.${PART}){2,3}):::?`, 'g');

/*
 * Helpers.
 */

/**
 * Everything a Python or R cell imports, as a captured run lists it: the cells of its own notebook as
 * `cell:<name>`, in the order it first reads them, then each notebook it imports, once, by address.
 */
export function listNativeImports(source: string, language: 'python' | 'r'): readonly string[] {
  const cells = language === 'python' ? listPythonCellImports(source) : listRCellImports(source);
  const notebooks = language === 'python' ? listPythonNotebookImports(source) : listRNotebookImports(source);
  return [...cells.map(name => `cell:${name}`), ...new Set(notebooks.map(entry => entry.specifier))];
}

/** The notebooks a Python cell imports, in source order, each where it's written. */
export function listPythonNotebookImports(source: string): readonly NativeNotebookImport[] {
  return [...source.matchAll(PYTHON_IMPORT_PATTERN)].flatMap(match => {
    const [, lead = '', path = ''] = match;
    return readImport(path, match.index + lead.length);
  });
}

/** The notebooks an R cell reads, in source order, each where it's written. */
export function listRNotebookImports(source: string): readonly NativeNotebookImport[] {
  const code = blankRStringsAndComments(source);
  return [...code.matchAll(R_READ_PATTERN)].flatMap(match => readImport(match[1] ?? '', match.index));
}

/**
 * How a Python or R cell spells the notebook at `specifier`: `typerion:@milo/my-data` as
 * `typerion.handle.milo.my_data`, and `typerion:examples/stars` as `typerion.examples.stars`.
 * @throws For anything but a notebook's address.
 */
export function computeNativeNotebookPath(specifier: string): string {
  const match = /^typerion:(@?)([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)$/.exec(specifier);
  if (match === null) {
    throw new Error(`${specifier} isn't a notebook's address.`);
  }
  const [, at, owner = '', name = ''] = match;
  const parts = at === '@' ? [HANDLE, owner, name] : [owner, name];
  return [PREFIX, ...parts.map(part => part.replaceAll('-', '_'))].join('.');
}

/** The address a native path names, or `undefined` for a path that names no notebook. */
export function readNativeNotebookSpecifier(path: string): string | undefined {
  const [prefix, ...parts] = path.split('.').map(part => part.replaceAll('_', '-'));
  if (prefix !== PREFIX) {
    return undefined;
  }
  const [first, second, third] = parts;
  const specifier = readSpecifierOf(parts.length, first, second, third);
  return specifier !== undefined && checkIsNodeSpecifier(specifier) ? specifier : undefined;
}

function readSpecifierOf(
  count: number,
  first: string | undefined,
  second: string | undefined,
  third: string | undefined
): string | undefined {
  if (count === 3 && first === HANDLE) {
    return `typerion:@${second}/${third}`;
  }
  if (count === 2 && first !== undefined && !RESERVED_WORKSPACES.has(first)) {
    return `typerion:${first}/${second}`;
  }
  return undefined;
}

function readImport(path: string, from: number): readonly NativeNotebookImport[] {
  const specifier = readNativeNotebookSpecifier(path);
  return specifier === undefined ? [] : [{specifier, path, from, to: from + path.length}];
}
