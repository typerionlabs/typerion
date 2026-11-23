import {parser} from '@lezer/python';

/*
 * Constants.
 */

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

/** `cell.<module>::` or `cell.<module>:::`, the one way an R cell reads another. */
const CELL_READ_PATTERN = /(?<![\w.])cell\.([a-z][a-z0-9_]*):::?/g;

/** A string, `"…"` or `'…'`, or a comment, `#…` to the line's end. */
const STRING_OR_COMMENT_PATTERN = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[^\n]*/g;

/** How much of the code before a string `checkIsKept` is shown, which is enough to name the call it's in. */
const KEPT_CONTEXT_LENGTH = 64;

/*
 * Helpers.
 */

/** The cells a Python cell imports, by name, each once, in each way Python can import a module. */
export function listPythonCellImports(source: string): readonly string[] {
  const modules = new Set<string>();
  parser.parse(source).iterate({
    enter(node) {
      if (node.name !== 'ImportStatement') {
        return;
      }
      for (const name of listPythonStatementImports(source.slice(node.from, node.to))) {
        modules.add(name);
      }
      return false;
    }
  });
  return [...modules];
}

/** The cells an R cell reads, by name, each once, in the order it first reads them. */
export function listRCellImports(source: string): readonly string[] {
  const code = blankRStringsAndComments(source);
  const names = [...code.matchAll(CELL_READ_PATTERN)].flatMap(match =>
    match[1] === undefined ? [] : [match[1].replaceAll('_', '-')]
  );
  return [...new Set(names)];
}

/**
 * `source` with each string and comment blanked to spaces, so what reads as code there is code, and
 * every place stays where it was. A string `checkIsKept` is given the code just before, which it can keep.
 */
export function blankRStringsAndComments(
  source: string,
  checkIsKept: (before: string) => boolean = () => false
): string {
  return source.replace(STRING_OR_COMMENT_PATTERN, (match, offset: number) => {
    const isString = !match.startsWith('#');
    const before = source.slice(Math.max(0, offset - KEPT_CONTEXT_LENGTH), offset);
    return isString && checkIsKept(before) ? match : ' '.repeat(match.length);
  });
}

function listPythonStatementImports(source: string): readonly string[] {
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

function listImportedItems(list: string | undefined): readonly string[] {
  return (list ?? '')
    .replace(/[()]/g, '')
    .split(',')
    .map(item => item.trim());
}
