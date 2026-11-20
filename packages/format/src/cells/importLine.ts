import {computeNativeNotebookPath} from '#/cells/nativeNotebookImports.ts';
import type {CellLanguage} from '#/types/notebook.ts';

/*
 * Types.
 */

/** What a notebook's exports cell shares: the values, then the types a TypeScript importer also gets. */
export type NotebookShares = {readonly values: readonly string[]; readonly types: readonly string[]};

/*
 * Constants.
 */

/** The row type a data or SQL cell exports beside its values. */
const ROW_TYPE = 'Row';

const EXPORTED_TYPE_PATTERN = /\bexport\s+(?:declare\s+)?(?:type|interface)\s+([A-Za-z_$][\w$]*)/g;

const REEXPORT_LIST_PATTERN = /\bexport\s+(type\s+)?\{([^}]*)\}/g;

/*
 * Helpers.
 */

/** The types an exports cell shares beside its values, which only TypeScript, data and SQL cells have. */
export function listSharedTypeNames(cell: {
  readonly language: CellLanguage;
  readonly source: string;
}): readonly string[] {
  if (cell.language === 'data' || cell.language === 'sql') {
    return [ROW_TYPE];
  }
  if (cell.language !== 'ts') {
    return [];
  }
  const declared = [...cell.source.matchAll(EXPORTED_TYPE_PATTERN)].flatMap(match =>
    match[1] === undefined ? [] : [match[1]]
  );
  return [...new Set([...declared, ...listReexportedTypes(cell.source)])];
}

/**
 * The line that imports what the notebook at `specifier` shares, in its exports cell's language:
 * `import {a, type T} from 'typerion:…'`, `from typerion.… import a`, or a `typerion.…::a` line for each
 * of R's names.
 */
export function writeImportLine(specifier: string, language: CellLanguage, shares: NotebookShares): string {
  if (language === 'py' || language === 'r') {
    const path = computeNativeNotebookPath(specifier);
    if (language === 'py') {
      return `from ${path} import ${shares.values.join(', ')}`;
    }
    // R reads a name where it uses it, as from a package, so its line is each name as R reads it.
    return shares.values.map(name => `${path}::${name}`).join('\n');
  }
  const names = [...shares.values, ...shares.types.map(name => `type ${name}`)];
  return `import {${names.join(', ')}} from '${specifier}';`;
}

/** `export type {A}` and `export {type B}` name types the value catalog leaves out. */
function listReexportedTypes(source: string): readonly string[] {
  return [...source.matchAll(REEXPORT_LIST_PATTERN)].flatMap(match =>
    (match[2] ?? '').split(',').flatMap(entry => {
      const words = entry.trim().split(/\s+/);
      const isType = match[1] !== undefined || words[0] === 'type';
      const name = words.at(-1);
      return isType && name !== undefined && name !== '' ? [name] : [];
    })
  );
}
