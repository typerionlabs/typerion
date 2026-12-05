import type {SyntaxNode} from '@lezer/common';
import {parser as javascriptParser} from '@lezer/javascript';
import {parser as pythonParser} from '@lezer/python';

import {blankRStringsAndComments, listPythonCellImports, listRCellImports} from '#/cells/cellImports.ts';
import {
  checkIsLuaName,
  describeLuaShare,
  listLuaCellImports,
  listLuaExports,
  listLuaNotebookImports,
  listLuaStarterShares,
  readLuaExports,
  renameLuaCellImports,
  writeLuaCellImport,
  writeLuaNotebookImport,
  writeLuaStarterImport
} from '#/cells/luaCells.ts';
import {listPythonNotebookImports, listRNotebookImports} from '#/cells/nativeNotebookImports.ts';
import type {NativeNotebookImport} from '#/cells/nativeNotebookImports.ts';
import {computeNativeNotebookPath} from '#/cells/nativeNotebookSpecifier.ts';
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
import {escapeRegExp} from '#/regExp.ts';
import type {Cell, CellLanguage} from '#/types/notebook.ts';
import type {SourceEdit} from '#/types/source.ts';

/*
 * Types.
 */

type ImportShares = {readonly values: readonly string[]; readonly types: readonly string[]};
type SyntaxResult<Value> = Value | Promise<Value>;

type LanguageSyntax = {
  readonly writeNotebookImport: (specifier: string, shares: ImportShares) => string;
  readonly listSharedTypes: ((source: string) => readonly string[]) | undefined;
  readonly listCellImports: ((source: string) => SyntaxResult<readonly string[]>) | undefined;
  readonly listNotebookImports:
    | ((source: string) => SyntaxResult<readonly NativeNotebookImport[]>)
    | undefined;
  readonly listValueExports: ((source: string) => SyntaxResult<readonly string[]>) | undefined;
  readonly listStarterShares:
    | ((source: string) => SyntaxResult<readonly {readonly name: string; readonly kind: 'value' | 'type'}[]>)
    | undefined;
  readonly writeCellImport: ((owner: string, name: string) => string) | undefined;
  readonly describeShare: (cellName: string, name: string) => string;
  readonly renameCellImports:
    | ((source: string, oldName: string, newName: string) => SyntaxResult<readonly SourceEdit[]>)
    | undefined;
  readonly readSharedExports:
    | ((source: string) => SyntaxResult<{readonly names: readonly string[]; readonly isDynamic: boolean}>)
    | undefined;
  readonly writeStarterImport:
    | ((owner: string, shares: readonly {readonly name: string; readonly kind: 'value' | 'type'}[]) => string)
    | undefined;
  readonly canImportTypes: true | undefined;
  readonly checkIsAttributeName: ((name: string) => boolean) | undefined;
  readonly readPackageImport: ((source: string, name: string) => string | undefined) | undefined;
  readonly checkDefinesName: ((source: string, name: string) => boolean) | undefined;
  readonly computeImportEdit: ((source: string, line: string) => SourceEdit) | undefined;
  /** Only a top-level binding can be shared without changing a nested scope. */
  readonly computeShareEdits:
    | ((source: string, name: string) => readonly SourceEdit[] | undefined)
    | undefined;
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
const ALL_PATTERN = /^__all__\s*=\s*[[(]([^\])]*)[\])]/m;

export const LANGUAGE_SYNTAX = {
  md: {
    readPackageImport: undefined,
    checkDefinesName: undefined,
    computeImportEdit: undefined,
    computeShareEdits: undefined,
    writeNotebookImport: writeTypeScriptImport,
    listSharedTypes: undefined,
    listCellImports: undefined,
    listNotebookImports: undefined,
    listValueExports: undefined,
    listStarterShares: undefined,
    readSharedExports: undefined,
    writeStarterImport: undefined,
    canImportTypes: undefined,
    checkIsAttributeName: undefined,
    renameCellImports: computeTextEdits,
    writeCellImport: undefined,
    describeShare: describeTypeScriptShare
  },
  data: {
    readPackageImport: undefined,
    checkDefinesName: undefined,
    computeImportEdit: undefined,
    computeShareEdits: undefined,
    writeNotebookImport: writeTypeScriptImport,
    listSharedTypes: listRowType,
    listCellImports: undefined,
    listNotebookImports: undefined,
    listValueExports: undefined,
    listStarterShares: undefined,
    readSharedExports: undefined,
    writeStarterImport: undefined,
    canImportTypes: undefined,
    checkIsAttributeName: undefined,
    renameCellImports: undefined,
    writeCellImport: undefined,
    describeShare: describeTypeScriptShare
  },
  ts: {
    readPackageImport: readTypeScriptPackageImport,
    checkDefinesName: checkDefinesTypeScriptName,
    computeImportEdit: undefined,
    computeShareEdits: computeTypeScriptShareEdits,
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
    readPackageImport: readPythonPackageImport,
    checkDefinesName: checkDefinesPythonName,
    computeImportEdit: computePythonImportEdit,
    computeShareEdits: computePythonShareEdits,
    writeNotebookImport: writePythonImport,
    listSharedTypes: undefined,
    listCellImports: listPythonCellImports,
    listNotebookImports: listPythonNotebookImports,
    listValueExports: listPythonExports,
    writeCellImport: writePythonCellImport,
    listStarterShares: listPythonStarterShares,
    readSharedExports: readPythonExports,
    writeStarterImport: writePythonStarterImport,
    canImportTypes: undefined,
    checkIsAttributeName: checkIsPythonName,
    renameCellImports: computePythonEdits,
    describeShare: describePythonShare
  },
  lua: {
    readPackageImport: undefined,
    checkDefinesName: undefined,
    computeImportEdit: undefined,
    computeShareEdits: undefined,
    writeNotebookImport: writeLuaNotebookImport,
    listSharedTypes: undefined,
    listCellImports: listLuaCellImports,
    listNotebookImports: listLuaNotebookImports,
    listValueExports: listLuaExports,
    writeCellImport: writeLuaCellImport,
    listStarterShares: listLuaStarterShares,
    readSharedExports: readLuaExports,
    writeStarterImport: writeLuaStarterImport,
    canImportTypes: undefined,
    checkIsAttributeName: checkIsLuaName,
    renameCellImports: renameLuaCellImports,
    describeShare: describeLuaShare
  },
  r: {
    readPackageImport: undefined,
    checkDefinesName: checkDefinesRName,
    computeImportEdit: undefined,
    computeShareEdits: undefined,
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
    canImportTypes: undefined,
    checkIsAttributeName: undefined,
    renameCellImports: computeREdits
  },
  sql: {
    readPackageImport: undefined,
    checkDefinesName: undefined,
    computeImportEdit: undefined,
    computeShareEdits: undefined,
    writeNotebookImport: writeTypeScriptImport,
    listSharedTypes: listRowType,
    listCellImports: undefined,
    listNotebookImports: undefined,
    listValueExports: undefined,
    listStarterShares: undefined,
    readSharedExports: undefined,
    writeStarterImport: undefined,
    canImportTypes: undefined,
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
export async function computeCellRenameEdits(
  cell: Pick<Cell, 'language' | 'source'>,
  oldName: string,
  newName: string
): Promise<readonly SourceEdit[]> {
  return (await LANGUAGE_SYNTAX[cell.language].renameCellImports?.(cell.source, oldName, newName)) ?? [];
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

function readPythonPackageImport(source: string, name: string): string | undefined {
  const root = pythonParser.parse(source).topNode;
  for (const node of listStatements(root).filter(statement => statement.name === 'ImportStatement')) {
    const statement = source.slice(node.from, node.to);
    const imported = readPythonImport(statement, name);
    if (imported !== undefined) {
      return imported;
    }
  }
  return undefined;
}

function readTypeScriptPackageImport(source: string, name: string): string | undefined {
  const root = javascriptParser.configure({dialect: 'ts jsx'}).parse(source).topNode;
  for (const node of root.getChildren('ImportDeclaration')) {
    const module = node.getChild('String');
    if (module === null) {
      continue;
    }
    const specifier = source.slice(module.from, module.to);
    const binding = readTypeScriptBinding(source, node, name);
    if (binding !== undefined) {
      return `import ${binding} from ${specifier}`;
    }
  }
  return undefined;
}

function readTypeScriptBinding(source: string, node: SyntaxNode, name: string): string | undefined {
  const direct = node
    .getChildren('VariableDefinition')
    .find(binding => source.slice(binding.from, binding.to) === name);
  if (direct !== undefined) {
    return node.getChild('Star') === null ? name : `* as ${name}`;
  }
  const binding = node
    .getChild('ImportGroup')
    ?.getChildren('VariableDefinition')
    .find(candidate => source.slice(candidate.from, candidate.to) === name);
  if (binding === undefined) {
    return undefined;
  }
  const previous = binding.prevSibling;
  const original = previous?.name === 'as' ? previous.prevSibling : binding;
  return original === null ? undefined : `{${source.slice(original.from, binding.to)}}`;
}

function readPythonImport(statement: string, name: string): string | undefined {
  const clean = statement.replace(/#[^\n]*/g, '').replace(/\\\n/g, '');
  const match = /^(?:from\s+([.\p{ID_Continue}]+)\s+)?import\s+([\s\S]+)$/u.exec(clean);
  if (match === null) {
    return undefined;
  }
  const [, module, entries = ''] = match;
  for (const entry of entries.replace(/[()]/g, '').split(',')) {
    const parts = entry.trim().split(/\s+as\s+/);
    const original = parts[0];
    const bound = parts[1] ?? (module === undefined ? original?.split('.')[0] : original);
    if (bound === name) {
      return module === undefined ? `import ${entry.trim()}` : `from ${module} import ${entry.trim()}`;
    }
  }
  return undefined;
}

function checkDefinesPythonName(source: string, name: string): boolean {
  return listStatements(pythonParser.parse(source).topNode).some(node => {
    if (!['AssignStatement', 'FunctionDefinition', 'ClassDefinition'].includes(node.name)) {
      return false;
    }
    const binding = node.getChild('VariableName');
    return binding !== null && source.slice(binding.from, binding.to) === name;
  });
}

function checkDefinesTypeScriptName(source: string, name: string): boolean {
  const root = javascriptParser.configure({dialect: 'ts jsx'}).parse(source).topNode;
  return listStatements(root)
    .filter(node => ['VariableDeclaration', 'FunctionDeclaration', 'ClassDeclaration'].includes(node.name))
    .some(node =>
      node.getChildren('VariableDefinition').some(binding => source.slice(binding.from, binding.to) === name)
    );
}

function checkDefinesRName(source: string, name: string): boolean {
  return new RegExp(`^${escapeRegExp(name)}\\s*(?:<-|=(?!=))`, 'm').test(blankRStringsAndComments(source));
}

function listStatements(root: SyntaxNode): readonly SyntaxNode[] {
  const nodes: SyntaxNode[] = [];
  for (let node = root.firstChild; node !== null; node = node.nextSibling) {
    if (node.name === 'StatementGroup') {
      nodes.push(...listStatements(node));
    } else {
      nodes.push(node);
    }
  }
  return nodes;
}

/** Keeps a module docstring and future imports ahead of an inserted import. */
function computePythonImportEdit(source: string, line: string): SourceEdit {
  const root = pythonParser.parse(source).topNode;
  const future = root
    .getChildren('ImportStatement')
    .filter(node => /^from\s+__future__\s+import\b/.test(source.slice(node.from, node.to)))
    .at(-1);
  const docstring = root.firstChild?.getChild('String');
  const anchor = future ?? docstring;
  const from = anchor?.to ?? 0;
  return {from, to: from, insert: `${from === 0 ? '' : '\n'}${line}\n`};
}

function computePythonShareEdits(source: string, name: string): readonly SourceEdit[] | undefined {
  const escaped = escapeRegExp(name);
  const definition = new RegExp(
    `^(?:${escaped}\\s*(?::[^=\\n]*)?=(?!=)|(?:async\\s+)?def\\s+${escaped}\\b|class\\s+${escaped}\\b|(?:from\\s+\\S+\\s+)?import\\s+.*\\b${escaped}\\b)`,
    'm'
  );
  if (!definition.test(source)) {
    return undefined;
  }
  const all = ALL_PATTERN.exec(source);
  if (all === null) {
    const separator = source === '' || source.endsWith('\n') ? '' : '\n';
    return [{from: source.length, to: source.length, insert: `${separator}__all__ = ['${name}']\n`}];
  }
  return [computeAllItemEdit(all, name)];
}

function computeAllItemEdit(all: RegExpExecArray, name: string): SourceEdit {
  const items = all[1] ?? '';
  const quote = items.includes('"') && !items.includes("'") ? '"' : "'";
  const quoted = `${quote}${name}${quote}`;
  const itemsStart = all.index + all[0].length - 1 - items.length;
  const trimmed = items.trimEnd();
  if (trimmed.trim() === '') {
    return {from: itemsStart, to: itemsStart + items.length, insert: quoted};
  }
  const at = itemsStart + trimmed.length;
  return {from: at, to: at, insert: trimmed.endsWith(',') ? ` ${quoted}` : `, ${quoted}`};
}

function computeTypeScriptShareEdits(source: string, name: string): readonly SourceEdit[] | undefined {
  const declaration = new RegExp(
    `^(?:declare\\s+)?(?:const|let|var|(?:async\\s+)?function\\s*\\*?|(?:abstract\\s+)?class|type|interface|enum)\\s+${escapeRegExp(name)}(?![\\w$])`,
    'm'
  ).exec(source);
  return declaration === null
    ? undefined
    : [{from: declaration.index, to: declaration.index, insert: 'export '}];
}
