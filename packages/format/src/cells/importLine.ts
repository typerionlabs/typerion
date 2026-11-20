import {computeNativeNotebookPath} from '#/cells/nativeNotebookImports.ts';
import type {CellLanguage} from '#/types/notebook.ts';

/*
 * Constants.
 */

/** The row type a data or SQL cell exports beside its values. */
const ROW_TYPE = 'Row';

const EXPORTED_TYPE_PATTERN = /\bexport\s+(?:declare\s+)?(?:type|interface)\s+([A-Za-z_$][\w$]*)/g;

const REEXPORT_LIST_PATTERN = /\bexport\s+(type\s+)?\{([^}]*)\}/g;

const TYPESCRIPT_IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u;

const PYTHON_IDENTIFIER = /^[\p{ID_Start}_]\p{ID_Continue}*$/u;

const PYTHON_KEYWORDS: ReadonlySet<string> = new Set(
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(
    ' '
  )
);

/**
 * A name R reads bare: letters, digits, dots and underscores,
 * starting with a letter or a dot not before a digit.
 */
const R_SYNTACTIC_NAME = /^(?:\p{L}|\.(?![0-9]))[\p{L}\p{N}._]*$/u;

const R_RESERVED: ReadonlySet<string> = new Set(
  'if else repeat while function for next break TRUE FALSE NULL Inf NaN NA NA_integer_ NA_real_ NA_character_ NA_complex_ in ...'.split(
    ' '
  )
);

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
 * of R's names. A name both a value and a type is imported once, as the value, which brings its type.
 * A name the language can't import is left out, and R writes a name it can't read bare in backticks.
 */
export function writeImportLine(
  specifier: string,
  language: CellLanguage,
  /** What the exports cell shares: its values, then the types a TypeScript importer also gets. */
  shares: {readonly values: readonly string[]; readonly types: readonly string[]}
): string {
  if (language === 'py') {
    const names = shares.values.filter(name => PYTHON_IDENTIFIER.test(name) && !PYTHON_KEYWORDS.has(name));
    return `from ${computeNativeNotebookPath(specifier)} import ${names.join(', ')}`;
  }
  if (language === 'r') {
    const path = computeNativeNotebookPath(specifier);
    // R reads a name where it uses it, as from a package, so its line is each name as R reads it.
    return shares.values
      .flatMap(name => {
        const written = writeRName(name);
        return written === undefined ? [] : [`${path}::${written}`];
      })
      .join('\n');
  }
  const values = shares.values.filter(checkIsTypeScriptImportable);
  const types = shares.types.filter(name => checkIsTypeScriptImportable(name) && !values.includes(name));
  const names = [...values, ...types.map(name => `type ${name}`)];
  return `import {${names.join(', ')}} from '${specifier}';`;
}

/** A name a TypeScript cell imports bare: an identifier, never `default`, which has no name to bind. */
function checkIsTypeScriptImportable(name: string): boolean {
  return TYPESCRIPT_IDENTIFIER.test(name) && name !== 'default';
}

/** `name` as R reads it after `::`, in backticks when it isn't a syntactic name, or `undefined` for none. */
function writeRName(name: string): string | undefined {
  if (R_SYNTACTIC_NAME.test(name) && !R_RESERVED.has(name)) {
    return name;
  }
  return name === '' || name.includes('`') ? undefined : `\`${name}\``;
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
