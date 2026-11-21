/*
 * Cell names: what `cell:<name>` and its spellings in each language refer to, and the edits that keep
 * every cell's reads pointing at a cell whose name changes.
 */

import {tsxLanguage} from '@codemirror/lang-javascript';
import type {CellEdit} from '@typerionlabs/compiler';
import type {Cell} from '@typerionlabs/format';
import {
  listSqlParameterMentions,
  listSqlTableMentions,
  listTextPlaceholders,
  listTypeScriptImports,
  SQL_CELL_CATALOG
} from '@typerionlabs/format/cells';

/*
 * Types.
 */

type TypeScriptImportRange = {
  readonly specifier: string;
  readonly from: number;
  readonly to: number;
};

type SyntaxNode = ReturnType<typeof tsxLanguage.parser.parse>['topNode'];

/*
 * Constants.
 */

/** Names double as file names and import specifiers, so they keep to a safe, readable alphabet. */
const CELL_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

const MAX_CELL_NAME_LENGTH = 64;

const DEFAULT_NAME_PREFIX = 'cell-';

const DEFAULT_NAME_PATTERN = /^cell-(\d+)$/;

/** Python, SQL and R read a cell through its name with each dash as an underscore. */
const MODULE_DASH = /-/g;

const PYTHON_CELL_IMPORT = /^[ \t]*(?:from[ \t]+cell\.\w+|import[ \t]+[^\n;]+)/gm;

const PYTHON_STRING_OR_COMMENT =
  /"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:[^"\\\n]|\\(?:\r\n|[\s\S]))*"|'(?:[^'\\\n]|\\(?:\r\n|[\s\S]))*'|#[^\n]*/g;

const R_CELL_READ = /(?<![\w.])cell\.(\w+):::?/g;

const R_STRING_OR_COMMENT =
  /[rR]"(-*)\([\s\S]*?\)\1"|[rR]"(-*)\[[\s\S]*?\]\2"|[rR]"(-*)\{[\s\S]*?\}\3"|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[^\n]*/g;

const TEXT_CELL_READ = /(?<![\w$.])cell\.([A-Za-z_$][\w$]*)/g;

const SQL_STRING_IDENTIFIER_OR_COMMENT =
  /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)/g;

/*
 * Helpers.
 */

/**
 * A name as typed, kept to characters a name can hold: lowercase, with spaces and underscores as dashes,
 * and anything else dropped. What that can't fix, such as a leading digit, `validateCellName` explains.
 */
export function normalizeCellNameInput(typed: string): string {
  return typed
    .toLowerCase()
    .replaceAll(/[\s_]+/g, '-')
    .replaceAll(/[^a-z0-9-]/g, '');
}

/** Why `name` can't name a cell, or `undefined` when it can. `currentName` is the cell's own. */
export function validateCellName(
  name: string,
  existingNames: readonly string[],
  currentName: string | undefined
): string | undefined {
  if (name.length === 0) {
    return 'A cell needs a name.';
  }
  if (!CELL_NAME_PATTERN.test(name)) {
    return 'Use lowercase letters, digits and dashes, starting with a letter.';
  }
  if (name.length > MAX_CELL_NAME_LENGTH) {
    return `A cell name can be at most ${MAX_CELL_NAME_LENGTH} characters.`;
  }
  if (name !== currentName && existingNames.includes(name)) {
    return `Another cell is already named ${name}.`;
  }
  return undefined;
}

/**
 * A new cell's name, one past every default name in use or issued on this page. `undefined` means the
 * next number cannot fit within the cell-name limit.
 */
export function computeNextCellName(
  existingNames: readonly string[],
  highestIssued: string
): string | undefined {
  const highest = existingNames.reduce((issued, name) => {
    const number = parseDefaultNameNumber(name);
    return number > issued ? number : issued;
  }, BigInt(highestIssued));
  const name = `${DEFAULT_NAME_PREFIX}${highest + 1n}`;
  return name.length > MAX_CELL_NAME_LENGTH ? undefined : name;
}

/** The exact decimal number in a default name, or `"0"` for an author's custom name. */
export function readDefaultNameNumber(name: string): string {
  return parseDefaultNameNumber(name).toString();
}

/**
 * The edits that point `cell`'s reads of the cell `oldName` at `newName`: a TypeScript import's
 * specifier, a Python import, an R read, a query's table or parameter, and a text cell's live value. A
 * string or comment that only mentions the name is left alone.
 */
export function computeCellRenameEdits(cell: Cell, oldName: string, newName: string): readonly CellEdit[] {
  switch (cell.language) {
    case 'ts':
      return computeTypeScriptEdits(cell.source, oldName, newName);
    case 'py':
      return [...cell.source.replace(PYTHON_STRING_OR_COMMENT, blank).matchAll(PYTHON_CELL_IMPORT)].flatMap(
        statement =>
          computeModuleEdits(statement[0], /(?<![\w.])cell\.(\w+)/g, oldName, newName).map(edit => ({
            ...edit,
            from: edit.from + statement.index,
            to: edit.to + statement.index
          }))
      );
    case 'r':
      return computeModuleEdits(
        cell.source.replace(R_STRING_OR_COMMENT, blank),
        R_CELL_READ,
        oldName,
        newName
      );
    case 'sql':
      return computeSqlEdits(cell.source, oldName, newName);
    case 'md':
      return computeTextEdits(cell.source, oldName, newName);
    case 'data':
      return [];
  }
}

function parseDefaultNameNumber(name: string): bigint {
  return BigInt(DEFAULT_NAME_PATTERN.exec(name)?.[1] ?? '0');
}

function computeTypeScriptEdits(source: string, oldName: string, newName: string): readonly CellEdit[] {
  const specifier = `cell:${oldName}`;
  const imports = listParsedImports(source);
  return imports.flatMap(entry => {
    if (entry.specifier !== specifier) {
      return [];
    }
    return [{from: entry.from + 1, to: entry.to - 1, insert: `cell:${newName}`}];
  });
}

function listParsedImports(source: string): readonly TypeScriptImportRange[] {
  // Lezer consumes one code unit per escaped line break. LF plus padding keeps CRLF continuations
  // inside their string while preserving every original source offset.
  const normalized = source.replaceAll('\r\n', '\n ');
  const parsed = tsxLanguage.parser.parse(normalized);
  const repaired = repairTypeStarExports(parsed, source, normalized);
  const tree = repaired === normalized ? parsed : tsxLanguage.parser.parse(repaired);
  const found: TypeScriptImportRange[] = [];
  const cursor = tree.cursor();
  do {
    const node = cursor.node;
    if (node.name !== 'String' && node.name !== 'TemplateString') {
      continue;
    }
    if (node.name === 'TemplateString' && node.getChild('Interpolation') !== null) {
      continue;
    }
    const specifier = readImportSpecifier(node, source);
    if (specifier === undefined) {
      continue;
    }
    found.push({specifier, from: node.from, to: node.to});
  } while (cursor.next());
  return found;
}

function repairTypeStarExports(
  tree: ReturnType<typeof tsxLanguage.parser.parse>,
  source: string,
  normalized: string
): string {
  const repaired = {source: normalized};
  tree.iterate({
    enter(node) {
      if (node.name !== 'ExportDeclaration') {
        return;
      }
      const keyword = readTypeStarKeyword(node.node, source);
      if (keyword === null) {
        return;
      }
      // Lezer recovers `export type *` as a type alias. Blanking its keyword restores the export
      // context without moving any source offsets or changing authored text.
      repaired.source =
        repaired.source.slice(0, keyword.from) +
        blank(source.slice(keyword.from, keyword.to)) +
        repaired.source.slice(keyword.to);
    }
  });
  return repaired.source;
}

function readTypeStarKeyword(node: SyntaxNode, source: string): SyntaxNode | null {
  const alias = node.getChild('TypeAliasDeclaration');
  if (alias === null) {
    return null;
  }
  const keyword = alias.getChild('type');
  const from = alias.getChild('TypeDefinition');
  if (keyword === null || from === null) {
    return null;
  }
  const continuation = source.slice(from.from, from.to);
  if (continuation !== 'from' && continuation !== 'as') {
    return null;
  }
  const hasStar = alias
    .getChildren('⚠')
    .some(
      error =>
        error.from >= keyword.to && error.to <= from.from && source.slice(error.from, error.to).trim() === '*'
    );
  return hasStar ? keyword : null;
}

function readImportSpecifier(node: SyntaxNode, source: string): string | undefined {
  if (!checkIsImportSpecifier(node)) {
    return undefined;
  }
  const quote = source[node.from];
  if ((quote !== "'" && quote !== '"' && quote !== '`') || source[node.to - 1] !== quote) {
    return undefined;
  }
  const literal = source.slice(node.from, node.to);
  return listTypeScriptImports(`import(${literal});`)?.[0]?.specifier;
}

function checkIsImportSpecifier(node: SyntaxNode): boolean {
  const parent = node.parent;
  if (parent === null) {
    return false;
  }
  switch (parent.name) {
    case 'ImportDeclaration':
      return true;
    case 'ExportDeclaration':
      return parent.getChild('from') !== null && parent.getChildren('String').at(-1)?.from === node.from;
  }
  const context = node.cursor();
  context.parent();
  while (context.name === 'ParenthesizedExpression') {
    if (!context.parent()) {
      break;
    }
  }
  return context.name === 'DynamicImport' || context.name === 'ImportType';
}

/** Edits for a language that reads a cell as a module, `cell.<name>` with underscores for dashes. */
function computeModuleEdits(
  source: string,
  pattern: RegExp,
  oldName: string,
  newName: string
): readonly CellEdit[] {
  const oldModule = computeModuleName(oldName);
  const insert = computeModuleName(newName);
  return [...source.matchAll(pattern)].flatMap(match => {
    if (match[1] !== oldModule) {
      return [];
    }
    const from = match.index + match[0].indexOf('cell.') + 'cell.'.length;
    return [{from, to: from + oldModule.length, insert}];
  });
}

function computeSqlEdits(source: string, oldName: string, newName: string): readonly CellEdit[] {
  const oldTable = computeModuleName(oldName);
  const insert = computeModuleName(newName);
  const unquoted = source.replace(SQL_STRING_IDENTIFIER_OR_COMMENT, blank);
  const tables = listSqlTableMentions(unquoted).flatMap(table => {
    const [catalog, name] = table.parts;
    if (catalog?.text.toLowerCase() !== SQL_CELL_CATALOG || name?.text.toLowerCase() !== oldTable) {
      return [];
    }
    return [{from: name.from, to: name.from + oldTable.length, insert}];
  });
  const parameters = listSqlParameterMentions(unquoted).flatMap(parameter =>
    parameter.cellText.toLowerCase() === oldTable
      ? [{from: parameter.cellFrom, to: parameter.cellTo, insert}]
      : []
  );
  return [...tables, ...parameters];
}

/** A text cell names a cell in its live values as `cell.<name>`, in camel case. */
function computeTextEdits(source: string, oldName: string, newName: string): readonly CellEdit[] {
  const oldProperty = computeTextProperty(oldName);
  const insert = computeTextProperty(newName);
  return listTextPlaceholders(source).flatMap(placeholder => {
    const start = source.indexOf(placeholder.expression, placeholder.from);
    const expression = tsxLanguage.parser.parse(placeholder.expression);
    return [...placeholder.expression.matchAll(TEXT_CELL_READ)].flatMap(match => {
      if (match[1] !== oldProperty || expression.resolveInner(match.index, 1).name !== 'VariableName') {
        return [];
      }
      const from = start + match.index + 'cell.'.length;
      return [{from, to: from + oldProperty.length, insert}];
    });
  });
}

function blank(text: string): string {
  return ' '.repeat(text.length);
}

function computeModuleName(cellName: string): string {
  return cellName.replace(MODULE_DASH, '_');
}

function computeTextProperty(cellName: string): string {
  return cellName.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()).replaceAll('-', '_');
}
