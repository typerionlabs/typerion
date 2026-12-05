import {blankRStringsAndComments, listPythonCellImports, listRCellImports} from '#/cells/cellImports.ts';
import {listLuaCellImports, listLuaImportedNames, listLuaNotebookImports} from '#/cells/luaCells.ts';
import {readNativeNotebookSpecifier} from '#/cells/nativeNotebookSpecifier.ts';

/*
 * Types.
 */

/** A directly selected imported name and its source location. */
export type NativeImportedName = {
  /** The notebook's address, such as `typerion:lab/peaks`, or the cell's, such as `cell:fits`. */
  readonly specifier: string;
  readonly name: string;
  readonly from: number;
  readonly to: number;
};

/** A notebook module path, its canonical address and its source location. */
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

const PREFIX = 'typerion';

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

/** A cell's module as a Python or R cell names it, `cell.<module>`, with the module. */
const CELL_PATH = 'cell\\.([a-z][a-z0-9_]*)';

/**
 * `from typerion.<path> import a, b as c` or `from cell.<module> import (a, b)`, with the path, the
 * cell's module, and what it imports.
 */
const PYTHON_NAMES_PATTERN = new RegExp(
  `^from[ \\t]+(${PREFIX}(?:\\.${PART}){2,3}|${CELL_PATH})[ \\t]+import[ \\t]+(\\([^)]*\\)|[^\\n#;]+)`,
  'gm'
);

/** What makes the code after it on its line run only sometimes, in R: a function, an `if` or a loop. */
const R_CONDITIONAL_PATTERN = /\b(?:function|if|for|while|repeat)\b|\\\(/;

/**
 * A Python string or comment: a triple-quoted string over any lines, a one-line string, or `#` to the
 * line's end. An import inside one never runs.
 */
const PYTHON_STRING_OR_COMMENT_PATTERN =
  /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|#[^\n]*/g;

/** A line that ends a function, `if` or loop's head, whose body R takes as the next line. */
const R_OPEN_HEAD_PATTERN = /(?:\)|\belse|\brepeat)\s*$/;

/** One name in an import's list, ahead of any `as` alias. */
const IMPORTED_NAME_PATTERN = /[A-Za-z_][A-Za-z0-9_]*/y;

/** `typerion.<path>::name` or `cell.<module>::name`, an R cell's read of one name from elsewhere. */
const R_NAME_READ_PATTERN = new RegExp(
  `(?<![\\w.])(${PREFIX}(?:\\.${PART}){2,3}|${CELL_PATH}):::?([A-Za-z.][A-Za-z0-9._]*)`,
  'g'
);

/** `typerion.<path>::` or `:::`, the way an R cell reads another notebook. */
const R_READ_PATTERN = new RegExp(`(?<![\\w.])(${PREFIX}(?:\\.${PART}){2,3}):::?`, 'g');

/*
 * Helpers.
 */

/**
 * Everything a worker cell imports, as a captured run lists it: the cells of its own notebook as
 * `cell:<name>`, in the order it first reads them, then each notebook it imports, once, by address.
 */
export async function listNativeImports(
  source: string,
  language: 'python' | 'r' | 'lua'
): Promise<readonly string[]> {
  const {cells, notebooks} = await readNativeImports(source, language);
  return [...cells.map(name => `cell:${name}`), ...new Set(notebooks.map(entry => entry.specifier))];
}

async function readNativeImports(
  source: string,
  language: 'python' | 'r' | 'lua'
): Promise<{
  readonly cells: readonly string[];
  readonly notebooks: readonly NativeNotebookImport[];
}> {
  switch (language) {
    case 'python':
      return {cells: listPythonCellImports(source), notebooks: listPythonNotebookImports(source)};
    case 'r':
      return {cells: listRCellImports(source), notebooks: listRNotebookImports(source)};
    case 'lua':
      return {cells: await listLuaCellImports(source), notebooks: await listLuaNotebookImports(source)};
    default:
      throw new Error(`Unknown native syntax: ${String(language satisfies never)}`);
  }
}

/**
 * Each name a Python or R cell takes from a notebook or another cell it imports by name, as the cell
 * runs, in source order, each where it's written: a Python import at the top level, not in a function or
 * under an `if`, and an R read outside any braces or function. A Python module imported whole, as
 * `import typerion.lab.x as x`, names none here. Whatever runs only sometimes stays the run's to judge.
 */
export function listNativeImportedNames(
  source: string,
  language: 'python' | 'r'
): readonly NativeImportedName[];
export function listNativeImportedNames(
  source: string,
  language: 'lua'
): Promise<readonly NativeImportedName[]>;
export function listNativeImportedNames(
  source: string,
  language: 'python' | 'r' | 'lua'
): readonly NativeImportedName[] | Promise<readonly NativeImportedName[]>;
export function listNativeImportedNames(
  source: string,
  language: 'python' | 'r' | 'lua'
): readonly NativeImportedName[] | Promise<readonly NativeImportedName[]> {
  switch (language) {
    case 'lua':
      return listLuaImportedNames(source);
    case 'r': {
      const code = blankRStringsAndComments(source);
      return [...code.matchAll(R_NAME_READ_PATTERN)].flatMap(match => {
        const [whole, path = '', cellModule, name = ''] = match;
        const specifier = readImportedSpecifier(path, cellModule);
        const from = match.index + whole.length - name.length;
        if (specifier === undefined || !checkIsRunAtTopLevel(code, match.index)) {
          return [];
        }
        return [{specifier, name, from, to: from + name.length}];
      });
    }
    case 'python':
      break;
    default:
      throw new Error(`Unknown native syntax: ${String(language satisfies never)}`);
  }
  // Strings and comments blanked to spaces keep every offset and line, so neither can name an import.
  const code = source.replaceAll(PYTHON_STRING_OR_COMMENT_PATTERN, text => text.replaceAll(/[^\n]/g, ' '));
  return [...code.matchAll(PYTHON_NAMES_PATTERN)].flatMap(match => {
    const [whole, path = '', cellModule, list = ''] = match;
    const specifier = readImportedSpecifier(path, cellModule);
    return specifier === undefined
      ? []
      : listPythonNames(list, match.index + whole.length - list.length, specifier);
  });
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
 * Whether R reaches `index` of `code` whenever the cell runs: outside any braces, on a line that starts
 * no function, `if` or loop before it, and not the body of one whose head ends the line before.
 */
function checkIsRunAtTopLevel(code: string, index: number): boolean {
  const before = code.slice(0, index);
  const depth = before.split('{').length - before.split('}').length;
  const lineStart = before.lastIndexOf('\n') + 1;
  const line = before.slice(lineStart);
  const previous = before.slice(0, Math.max(lineStart - 1, 0)).trimEnd();
  const head = previous.slice(previous.lastIndexOf('\n') + 1);
  const isBody = R_CONDITIONAL_PATTERN.test(head) && R_OPEN_HEAD_PATTERN.test(head);
  return depth === 0 && !R_CONDITIONAL_PATTERN.test(line) && !isBody;
}

/** Each name in a Python import's list, `a, b as c` or `(a, b)`, where it starts at `offset`. */
function listPythonNames(list: string, offset: number, specifier: string): readonly NativeImportedName[] {
  const names: NativeImportedName[] = [];
  let position = 0;
  for (const item of list.split(',')) {
    const start = item.search(/[A-Za-z_]/);
    IMPORTED_NAME_PATTERN.lastIndex = start;
    const name = start === -1 ? undefined : IMPORTED_NAME_PATTERN.exec(item)?.[0];
    if (name !== undefined) {
      const from = offset + position + start;
      names.push({specifier, name, from, to: from + name.length});
    }
    position += item.length + 1;
  }
  return names;
}

/** The address a Python or R cell's import names: a cell's by its module, else a notebook's. */
function readImportedSpecifier(path: string, cellModule: string | undefined): string | undefined {
  return cellModule === undefined
    ? readNativeNotebookSpecifier(path)
    : `cell:${cellModule.replaceAll('_', '-')}`;
}

function readImport(path: string, from: number): readonly NativeNotebookImport[] {
  const specifier = readNativeNotebookSpecifier(path);
  return specifier === undefined ? [] : [{specifier, path, from, to: from + path.length}];
}
