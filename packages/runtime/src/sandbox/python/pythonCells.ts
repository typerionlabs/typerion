/*
 * Python cells as the runtime reads them. A Python cell imports another as `cell.<name>`, with the
 * name's dashes as underscores, since a Python module name can't hold a dash. A cell name holds no
 * underscore, so each module names one cell.
 */

import type {PythonInput} from '#/sandbox/python/pythonLane.ts';
import {checkIsSignal} from '#/sandbox/signals.ts';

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

/**
 * What a Python cell receives of a cell's exports: each signal read for its value, which subscribes
 * the reader, and each value the structured clone algorithm can copy. Functions, and anything else it
 * can't, stay behind by what they are, so an import of one says why.
 */
export function readPythonInput(
  exports: Readonly<Record<string, unknown>>,
  language: PythonInput['language']
): PythonInput {
  const values: Record<string, unknown> = {};
  const leftBehind: Record<string, string> = {};
  for (const [name, exported] of Object.entries(exports)) {
    const value = checkIsSignal(exported) ? exported.get() : exported;
    const kind = describeUncloneable(value);
    if (kind === undefined) {
      values[name] = value;
    } else {
      leftBehind[name] = kind;
    }
  }
  return {language, values, leftBehind};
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

function describeUncloneable(value: unknown): string | undefined {
  if (typeof value === 'function') {
    return 'a function';
  }
  try {
    structuredClone(value);
    return undefined;
  } catch {
    return 'a value with no Python form';
  }
}
