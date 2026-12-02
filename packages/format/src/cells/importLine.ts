import {listPythonCellImports, listRCellImports} from '#/cells/cellImports.ts';
import {
  computeNativeNotebookPath,
  listPythonNotebookImports,
  listRNotebookImports
} from '#/cells/nativeNotebookImports.ts';
import type {NativeNotebookImport} from '#/cells/nativeNotebookImports.ts';
import {listPythonExports, readPythonExports} from '#/cells/pythonCells.ts';
import {listRExports} from '#/cells/rCells.ts';
import {
  computePythonEdits,
  computeREdits,
  computeSqlEdits,
  computeTextEdits,
  computeTypeScriptEdits
} from '#/cells/renameImports.ts';
import {listTypeScriptExportPositions, listTypeScriptStarterShares} from '#/cells/typeScriptCells.ts';
import type {Cell, CellLanguage} from '#/types/notebook.ts';
import type {SourceEdit} from '#/types/source.ts';

/*
 * Types.
 */

type ImportShares = {readonly values: readonly string[]; readonly types: readonly string[]};

type LanguageSyntax = {
  readonly writeNotebookImport: (specifier: string, shares: ImportShares) => string;
  readonly listSharedTypes: ((source: string) => readonly string[]) | undefined;
  readonly listCellImports: ((source: string) => readonly string[]) | undefined;
  readonly listNotebookImports: ((source: string) => readonly NativeNotebookImport[]) | undefined;
  readonly listValueExports: ((source: string) => readonly string[]) | undefined;
  readonly listStarterShares:
    | ((source: string) => readonly {readonly name: string; readonly kind: 'value' | 'type'}[])
    | undefined;
  readonly writeCellImport: ((owner: string, name: string) => string) | undefined;
  readonly describeShare: (cellName: string, name: string) => string;
  readonly renameCellImports:
    | ((source: string, oldName: string, newName: string) => readonly SourceEdit[])
    | undefined;
  readonly readSharedExports:
    | ((source: string) => {readonly names: readonly string[]; readonly isDynamic: boolean})
    | undefined;
  readonly writeStarterImport:
    | ((owner: string, shares: readonly {readonly name: string; readonly kind: 'value' | 'type'}[]) => string)
    | undefined;
  readonly canImportTypes: boolean;
  readonly checkIsAttributeName: ((name: string) => boolean) | undefined;
};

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
const R_SYNTACTIC_NAME = /^(?:\p{L}|\.(?![0-9]))[\p{L}\p{N}._]*$/u;
const R_RESERVED: ReadonlySet<string> = new Set(
  'if else repeat while function for next break TRUE FALSE NULL Inf NaN NA NA_integer_ NA_real_ NA_character_ NA_complex_ in ...'.split(
    ' '
  )
);

export const LANGUAGE_SYNTAX = {
  md: {
    writeNotebookImport: writeTypeScriptImport,
    listSharedTypes: undefined,
    listCellImports: undefined,
    listNotebookImports: undefined,
    listValueExports: undefined,
    listStarterShares: undefined,
    readSharedExports: undefined,
    writeStarterImport: undefined,
    canImportTypes: false,
    checkIsAttributeName: undefined,
    renameCellImports: computeTextEdits,
    writeCellImport: undefined,
    describeShare: describeTypeScriptShare
  },
  data: {
    writeNotebookImport: writeTypeScriptImport,
    listSharedTypes: listRowType,
    listCellImports: undefined,
    listNotebookImports: undefined,
    listValueExports: undefined,
    listStarterShares: undefined,
    readSharedExports: undefined,
    writeStarterImport: undefined,
    canImportTypes: false,
    checkIsAttributeName: undefined,
    renameCellImports: undefined,
    writeCellImport: undefined,
    describeShare: describeTypeScriptShare
  },
  ts: {
    writeNotebookImport: writeTypeScriptImport,
    listSharedTypes: listTypeScriptTypes,
    listCellImports: undefined,
    listNotebookImports: undefined,
    listValueExports: listTypeScriptValues,
    listStarterShares: listTypeScriptStarterShares,
    readSharedExports: undefined,
    writeStarterImport: writeTypeScriptStarterImport,
    canImportTypes: true,
    checkIsAttributeName: undefined,
    renameCellImports: computeTypeScriptEdits,
    writeCellImport: writeTypeScriptCellImport,
    describeShare: describeTypeScriptShare
  },
  py: {
    writeNotebookImport: writePythonImport,
    listSharedTypes: undefined,
    listCellImports: listPythonCellImports,
    listNotebookImports: listPythonNotebookImports,
    listValueExports: listPythonExports,
    writeCellImport: writePythonCellImport,
    listStarterShares: listPythonStarterShares,
    readSharedExports: readPythonExports,
    writeStarterImport: writePythonStarterImport,
    canImportTypes: false,
    checkIsAttributeName: checkIsPythonName,
    renameCellImports: computePythonEdits,
    describeShare: describePythonShare
  },
  r: {
    writeNotebookImport: writeRImport,
    listSharedTypes: undefined,
    listCellImports: listRCellImports,
    listNotebookImports: listRNotebookImports,
    listValueExports: listRExports,
    writeCellImport: writeRCellImport,
    describeShare: describeRShare,
    listStarterShares: undefined,
    readSharedExports: readRExports,
    writeStarterImport: undefined,
    canImportTypes: false,
    checkIsAttributeName: undefined,
    renameCellImports: computeREdits
  },
  sql: {
    writeNotebookImport: writeTypeScriptImport,
    listSharedTypes: listRowType,
    listCellImports: undefined,
    listNotebookImports: undefined,
    listValueExports: undefined,
    listStarterShares: undefined,
    readSharedExports: undefined,
    writeStarterImport: undefined,
    canImportTypes: false,
    checkIsAttributeName: undefined,
    renameCellImports: computeSqlEdits,
    writeCellImport: undefined,
    describeShare: describeTypeScriptShare
  }
} satisfies Readonly<Record<CellLanguage, LanguageSyntax>>;

/*
 * Helpers.
 */

/** The types an exports cell shares beside its values, which only TypeScript, data and SQL cells have. */
export function listSharedTypeNames(cell: {
  readonly language: CellLanguage;
  readonly source: string;
}): readonly string[] {
  return LANGUAGE_SYNTAX[cell.language].listSharedTypes?.(cell.source) ?? [];
}

/** Imports a notebook's values and types, omitting names the receiving language cannot import. */
export function writeImportLine(
  specifier: string,
  language: CellLanguage,
  shares: {readonly values: readonly string[]; readonly types: readonly string[]}
): string {
  return LANGUAGE_SYNTAX[language].writeNotebookImport(specifier, shares);
}

/** Rewrites only cell references, preserving strings, comments and the authored spelling around them. */
export function computeCellRenameEdits(
  cell: Pick<Cell, 'language' | 'source'>,
  oldName: string,
  newName: string
): readonly SourceEdit[] {
  return LANGUAGE_SYNTAX[cell.language].renameCellImports?.(cell.source, oldName, newName) ?? [];
}

function readRExports(source: string): {readonly names: readonly string[]; readonly isDynamic: boolean} {
  return {names: listRExports(source), isDynamic: false};
}

function writePythonStarterImport(
  owner: string,
  shares: readonly {readonly name: string; readonly kind: 'value' | 'type'}[]
): string {
  const values = shares.filter(shared => shared.kind === 'value').map(shared => shared.name);
  return `from cell.${owner.replaceAll('-', '_')} import ${values.join(', ')}\n\n`;
}

function writeTypeScriptStarterImport(
  owner: string,
  shares: readonly {readonly name: string; readonly kind: 'value' | 'type'}[]
): string {
  const imports = shares.map(shared => (shared.kind === 'type' ? `type ${shared.name}` : shared.name));
  return `import {${imports.join(', ')}} from 'cell:${owner}';\n\n`;
}

function checkIsPythonName(name: string): boolean {
  return PYTHON_IDENTIFIER.test(name) && !PYTHON_KEYWORDS.has(name);
}

function listRowType(): readonly string[] {
  return [ROW_TYPE];
}

function listTypeScriptTypes(source: string): readonly string[] {
  const declared = [...source.matchAll(EXPORTED_TYPE_PATTERN)].flatMap(match =>
    match[1] === undefined ? [] : [match[1]]
  );
  return [...new Set([...declared, ...listReexportedTypes(source)])];
}

function listTypeScriptValues(source: string): readonly string[] {
  return [...(listTypeScriptExportPositions(source)?.keys() ?? [])];
}

function listPythonStarterShares(source: string): readonly {readonly name: string; readonly kind: 'value'}[] {
  return listPythonExports(source).map(name => ({name, kind: 'value'}));
}

function writePythonImport(specifier: string, shares: ImportShares): string {
  const names = shares.values.filter(checkIsPythonName);
  return `from ${computeNativeNotebookPath(specifier)} import ${names.join(', ')}`;
}

function writeRImport(specifier: string, shares: ImportShares): string {
  const path = computeNativeNotebookPath(specifier);
  return shares.values
    .flatMap(name => {
      const written = writeRName(name);
      return written === undefined ? [] : [`${path}::${written}`];
    })
    .join('\n');
}

function writeTypeScriptImport(specifier: string, shares: ImportShares): string {
  const values = shares.values.filter(checkIsTypeScriptImportable);
  const types = shares.types.filter(name => checkIsTypeScriptImportable(name) && !values.includes(name));
  const names = [...values, ...types.map(name => `type ${name}`)];
  return `import {${names.join(', ')}} from '${specifier}';`;
}

function writeTypeScriptCellImport(owner: string, name: string): string {
  return `import {${name}} from 'cell:${owner}'`;
}

function writePythonCellImport(owner: string, name: string): string {
  return `from cell.${owner.replaceAll('-', '_')} import ${name}`;
}

function writeRCellImport(owner: string, name: string): string {
  return `${name} <- cell.${owner.replaceAll('-', '_')}::${name}`;
}

function describeTypeScriptShare(cellName: string, name: string): string {
  return `export \`${name}\` from cell \`${cellName}\``;
}

function describePythonShare(cellName: string, name: string): string {
  return `add \`${name}\` to \`__all__\` in cell \`${cellName}\``;
}

function describeRShare(cellName: string, name: string): string {
  return `mark \`${name}\` with \`#' @export\` in cell \`${cellName}\``;
}

function checkIsTypeScriptImportable(name: string): boolean {
  return TYPESCRIPT_IDENTIFIER.test(name) && name !== 'default';
}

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
