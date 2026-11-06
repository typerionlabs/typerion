/*
 * Python cells as the runtime reads them. A Python cell imports another as `cell.<name>`, with the
 * name's dashes as underscores, since a Python module name can't hold a dash. A cell name holds no
 * underscore, so each module names one cell.
 */

/*
 * Constants.
 */

const CELL_PACKAGE = 'cell';

/** `from cell.<module> import …`, at the start of a line. */
const FROM_CELL_PATTERN = /^[ \t]*from[ \t]+cell\.([a-z][a-z0-9_]*)\b/gm;

/** `from cell import a, b` or `from cell import (a, b)`, with what it imports. */
const FROM_PACKAGE_PATTERN = /^[ \t]*from[ \t]+cell[ \t]+import[ \t]+(\([^)]*\)|[^\n#;]+)/gm;

/** `import cell.a, cell.b as b`, with every module it names. */
const PLAIN_IMPORT_PATTERN = /^[ \t]*import[ \t]+([^\n#;]+)/gm;

/** One module a plain import names, when it's a cell's. */
const CELL_MODULE_PATTERN = /^cell\.([a-z][a-z0-9_]*)\b/;

/** One name `from cell import` takes, ahead of any `as` alias. */
const IMPORTED_NAME_PATTERN = /^([a-z][a-z0-9_]*)\b/;

/** How Python says it ran out of memory: a bare `MemoryError`, which names no limit and no remedy. */
const OUT_OF_MEMORY_PATTERN = /^MemoryError\b/m;

/** The most a desktop browser gave Python, measured on 2026-11-03. A phone gives less, so "at most". */
const OUT_OF_MEMORY_SENTENCE =
  'Python ran out of memory: a browser gives it 4 GB at most. Work on less data at once.';

/*
 * Helpers.
 */

/** The module Python imports a cell as: `fetch-users` is `cell.fetch_users`. */
export function computePythonModulePath(cellName: string): string {
  return `${CELL_PACKAGE}.${cellName.replaceAll('-', '_')}`;
}

/** The cells a Python cell imports, by name, each once, in each way Python can import a module. */
export function listPythonCellImports(source: string): readonly string[] {
  const fromModules = [...source.matchAll(FROM_CELL_PATTERN)].map(match => match[1]);
  const fromPackage = [...source.matchAll(FROM_PACKAGE_PATTERN)].flatMap(match =>
    listImportedItems(match[1]).map(item => IMPORTED_NAME_PATTERN.exec(item)?.[1])
  );
  const plain = [...source.matchAll(PLAIN_IMPORT_PATTERN)].flatMap(match =>
    listImportedItems(match[1]).map(item => CELL_MODULE_PATTERN.exec(item)?.[1])
  );
  const modules = [...fromModules, ...fromPackage, ...plain].flatMap(module =>
    module === undefined ? [] : [module.replaceAll('_', '-')]
  );
  return [...new Set(modules)];
}

/** `error`, led by a sentence that says what to do when Python ran out of memory. */
export function describeOutOfMemory(error: string): string {
  return OUT_OF_MEMORY_PATTERN.test(error) ? `${OUT_OF_MEMORY_SENTENCE}\n\n${error}` : error;
}

function listImportedItems(list: string | undefined): readonly string[] {
  return (list ?? '')
    .replace(/[()]/g, '')
    .split(',')
    .map(item => item.trim());
}
