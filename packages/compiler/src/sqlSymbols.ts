/*
 * What a name in a SQL cell's query stands for, read from the query and the cells above it: a cell's
 * table, a value a cell shares, a column of a table whose columns are known, or a function. A data
 * cell's columns come from its header, and a SQL cell's from the columns its file records for it.
 * Another cell's list of rows is typed by the checker, which describes it instead.
 */

import type {Cell, ResultColumn, ResultColumnType} from '@typerionlabs/format';
import {
  blankSqlStringsAndComments,
  computeSqlTableName,
  listSqlParameterMentions,
  listSqlTableMentions,
  SQL_CELL_CATALOG
} from '@typerionlabs/format/cells';
import type {SqlTableMention} from '@typerionlabs/format/cells';
import {readDataTable} from '@typerionlabs/format/data';
import {escapeRegExp} from '@typerionlabs/format/reg-exp';

import {describeSqlFunction, SQL_FUNCTIONS} from '#/sqlFunctions.ts';
import type {SqlFunction} from '#/sqlFunctions.ts';
import type {CellSpan} from '#/types/language.ts';

/*
 * Types.
 */

/** A cell a query can read. */
export type SqlReadCell = Exclude<Cell, {readonly language: 'md'}>;

/** A table a query names: a data or SQL cell's own rows, or a list of rows another cell shares. */
export type SqlTableRead = {
  /** As the query writes it, such as `cell.planets.distances`. */
  readonly name: string;
  readonly cell: SqlReadCell;
  /** `undefined` for a data or SQL cell, whose table is the cell itself. */
  readonly exportName: string | undefined;
  /** `undefined` while they're unknown here: another cell's rows, or a SQL cell whose file records none. */
  readonly columns: readonly ResultColumn[] | undefined;
};

/**
 * Which part of a name the cursor is on: `cell` itself, the cell's name, the name the cell shares, or
 * the alias the query gives the table, as in `m.target`.
 */
export type SqlNamePart = 'catalog' | 'cell' | 'export' | 'alias';

export type SqlSymbol =
  | {
      readonly kind: 'table';
      readonly span: CellSpan;
      readonly table: SqlTableRead;
      readonly part: SqlNamePart;
    }
  | {
      readonly kind: 'value';
      readonly span: CellSpan;
      readonly name: string;
      readonly cell: SqlReadCell;
      readonly exportName: string;
      readonly part: SqlNamePart;
    }
  | {
      readonly kind: 'column';
      readonly span: CellSpan;
      readonly table: SqlTableRead;
      readonly column: ResultColumn;
    }
  | {readonly kind: 'function'; readonly span: CellSpan; readonly fn: SqlFunction};

type MentionedTable = {readonly table: SqlTableRead; readonly alias: string | undefined};

type NamePart = {readonly text: string; readonly from: number; readonly to: number};

/*
 * Constants.
 */

const KIND_NAMES: Readonly<Record<SqlReadCell['language'], string>> = {
  data: 'data cell',
  sql: 'SQL cell',
  ts: 'TypeScript cell',
  py: 'Python cell',
  r: 'R cell'
};

const TYPE_NAMES: Readonly<Record<ResultColumnType, string>> = {
  number: 'number',
  text: 'text',
  boolean: 'boolean',
  date: 'date',
  datetime: 'timestamp',
  time: 'time',
  bytes: 'bytes',
  other: 'nested value'
};

/** A dotted name, with spaces allowed around its dots, as SQL allows. */
const NAME_CHAIN_PATTERN = /[A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*/g;

const NAME_PART_PATTERN = /[A-Za-z_]\w*/g;

/** Only a name followed by `(` is a call, so a column named `count` stays a column. */
const CALL_AFTER = /^\s*\(/;

const NO_RENAME = 'There’s no table or column to rename here.';

const CELL_NAME_RENAME = 'That’s a cell’s name. Rename the cell by its name instead.';

/*
 * Helpers.
 */

/**
 * The table, value, column or function the query's name at `offset` stands for, or none. A name in a
 * string or a comment stands for nothing, and so does a column two of the query's tables share
 * unqualified, as it's ambiguous in SQL too.
 */
export function readSqlSymbolAt(
  cells: readonly Cell[],
  cellName: string,
  source: string,
  offset: number
): SqlSymbol | undefined {
  const index = cells.findIndex(cell => cell.name === cellName);
  const above = cells.slice(0, Math.max(index, 0)).filter(cell => cell.language !== 'md');
  const bySqlName = new Map(above.map(cell => [computeSqlTableName(cell.name).toLowerCase(), cell]));
  const mentions = listSqlTableMentions(source);
  const mentioned = mentions.flatMap(mention => {
    const table = readTable(mention, bySqlName);
    return table === undefined ? [] : [{mention, table}];
  });
  const atTable = mentioned.find(({mention}) => checkIsInside(readNameSpan(mention), offset));
  if (atTable !== undefined) {
    return readTableSymbol(atTable.mention, atTable.table, offset);
  }
  const parameter = readValueSymbol(source, offset, bySqlName);
  if (parameter !== undefined) {
    return parameter;
  }
  const blanked = blankSqlStringsAndComments(source);
  const tables = mentioned.map(({mention, table}) => ({table, alias: mention.alias}));
  return (
    readFunctionSymbol(blanked, offset) ??
    readAliasSymbol(blanked, offset, tables) ??
    readColumnSymbol(blanked, offset, tables)
  );
}

/** What a hover shows for `symbol`. `typeHover` is the checker's own hover of another cell's name. */
export function describeSqlSymbol(symbol: SqlSymbol, typeHover: string | undefined): string {
  switch (symbol.kind) {
    case 'function':
      return describeSqlFunction(symbol.fn);
    case 'column':
      return `\`${symbol.column.name}\` ${describeType(symbol.column)}, in \`${symbol.table.name}\`.`;
    case 'value':
      return joinHover([
        `\`$${symbol.name}\``,
        `A value from ${KIND_NAMES[symbol.cell.language]} \`${symbol.cell.name}\`.`,
        typeHover
      ]);
    case 'table':
      return joinHover([
        `\`${symbol.table.name}\``,
        `A table from ${KIND_NAMES[symbol.table.cell.language]} \`${symbol.table.cell.name}\`.`,
        symbol.table.exportName === undefined ? describeColumns(symbol.table.columns) : typeHover
      ]);
  }
}

/**
 * Why a rename at `symbol` can't go ahead from the query, or `undefined` for a name another cell shares,
 * which is renamed where that cell defines it.
 */
export function describeSqlRenameRefusal(symbol: SqlSymbol | undefined): string | undefined {
  if (symbol === undefined || symbol.kind === 'function') {
    return NO_RENAME;
  }
  if (symbol.kind === 'column') {
    return describeColumnRename(symbol.column.name, symbol.table);
  }
  const owner = symbol.kind === 'table' ? symbol.table.cell : symbol.cell;
  const exportName = symbol.kind === 'table' ? symbol.table.exportName : symbol.exportName;
  if (symbol.part === 'catalog') {
    return NO_RENAME;
  }
  if (symbol.part === 'alias' && symbol.kind === 'table') {
    return `That’s this query’s name for \`${symbol.table.name}\`, so change it in the query.`;
  }
  if (symbol.part === 'cell' || exportName === undefined) {
    return CELL_NAME_RENAME;
  }
  return owner.language === 'r'
    ? `\`${exportName}\` is named in R cell \`${owner.name}\`, and R names can’t be renamed, since a name in R can also be a column.`
    : undefined;
}

/**
 * Where a data or SQL cell makes a column: a data cell's header field, or the `as` that names it in a
 * query, else the name itself, else the cell's start.
 */
export function findSqlColumnDefinition(table: SqlTableRead, columnName: string): CellSpan {
  const {cell} = table;
  if (cell.language === 'data') {
    const {columns, header} = readDataTable(cell);
    const column = columns.find(candidate => candidate.name === columnName);
    const field = column === undefined ? undefined : header[column.index];
    return field === undefined ? {from: 0, to: 0} : {from: field.from, to: field.to};
  }
  const blanked = blankSqlStringsAndComments(cell.source);
  const escaped = escapeRegExp(columnName);
  const named =
    new RegExp(`\\bas\\s+(${escaped})\\b`, 'id').exec(blanked) ??
    new RegExp(`\\b(${escaped})\\b`, 'id').exec(blanked);
  const span = named?.indices?.[1];
  return span === undefined ? {from: 0, to: 0} : {from: span[0], to: span[1]};
}

function readTable(
  mention: SqlTableMention,
  bySqlName: ReadonlyMap<string, SqlReadCell>
): SqlTableRead | undefined {
  const [catalog, cellPart, exportPart, extra] = mention.parts;
  const cell = cellPart === undefined ? undefined : bySqlName.get(cellPart.text.toLowerCase());
  if (catalog?.text.toLowerCase() !== SQL_CELL_CATALOG || cell === undefined || extra !== undefined) {
    return undefined;
  }
  const name = mention.parts.map(part => part.text).join('.');
  const isOwnTable = cell.language === 'data' || cell.language === 'sql';
  if (isOwnTable) {
    return exportPart === undefined
      ? {name, cell, exportName: undefined, columns: readOwnColumns(cell)}
      : undefined;
  }
  return exportPart === undefined ? undefined : {name, cell, exportName: exportPart.text, columns: undefined};
}

function readOwnColumns(cell: SqlReadCell): readonly ResultColumn[] | undefined {
  if (cell.language === 'sql') {
    return cell.columns;
  }
  if (cell.language !== 'data') {
    return undefined;
  }
  return readDataTable(cell)
    .columns.filter(column => column.isValid)
    .map(({name, valueType, hasBlank}) => ({name, type: valueType, hasBlank}));
}

function readTableSymbol(mention: SqlTableMention, table: SqlTableRead, offset: number): SqlSymbol {
  const [, cellPart, exportPart] = mention.parts;
  const part = readNamePart(offset, cellPart?.from ?? mention.to, exportPart?.from);
  return {kind: 'table', span: readNameSpan(mention), table, part};
}

function readValueSymbol(
  source: string,
  offset: number,
  bySqlName: ReadonlyMap<string, SqlReadCell>
): SqlSymbol | undefined {
  const mention = listSqlParameterMentions(source).find(candidate => checkIsInside(candidate, offset));
  const cell = mention === undefined ? undefined : bySqlName.get(mention.cellText.toLowerCase());
  if (
    mention?.exportName === undefined ||
    cell === undefined ||
    cell.language === 'data' ||
    cell.language === 'sql'
  ) {
    return undefined;
  }
  return {
    kind: 'value',
    span: {from: mention.from, to: mention.to},
    name: mention.name,
    cell,
    exportName: mention.exportName,
    part: readNamePart(offset, mention.cellFrom, mention.to - mention.exportName.length)
  };
}

function readFunctionSymbol(blanked: string, offset: number): SqlSymbol | undefined {
  const word = [...blanked.matchAll(NAME_PART_PATTERN)].find(match =>
    checkIsInside({from: match.index, to: match.index + match[0].length}, offset)
  );
  if (word === undefined || !CALL_AFTER.test(blanked.slice(word.index + word[0].length))) {
    return undefined;
  }
  const fn = SQL_FUNCTIONS.find(candidate => candidate.name === word[0].toLowerCase());
  return fn === undefined
    ? undefined
    : {kind: 'function', span: {from: word.index, to: word.index + word[0].length}, fn};
}

/** The table an alias before a dot names, as in `m.target`. */
function readAliasSymbol(
  blanked: string,
  offset: number,
  mentioned: readonly MentionedTable[]
): SqlSymbol | undefined {
  const [first, second] = readChainAt(blanked, offset);
  const table =
    first !== undefined && second !== undefined && checkIsInside(first, offset)
      ? findQualifiedTable(first.text, mentioned)
      : undefined;
  return table === undefined
    ? undefined
    : {kind: 'table', span: {from: first.from, to: first.to}, table, part: 'alias'};
}

/**
 * A column the name at `offset` names: after a table's alias or name and a dot, or alone when exactly
 * one of the query's tables has it.
 */
function readColumnSymbol(
  blanked: string,
  offset: number,
  mentioned: readonly MentionedTable[]
): SqlSymbol | undefined {
  const parts = readChainAt(blanked, offset);
  const index = parts.findIndex(part => checkIsInside(part, offset));
  const part = parts[index];
  if (part === undefined) {
    return undefined;
  }
  const span = {from: part.from, to: part.to};
  if (index > 0) {
    const qualifier = parts
      .slice(0, index)
      .map(each => each.text)
      .join('.');
    const table = findQualifiedTable(qualifier, mentioned);
    const column = table === undefined ? undefined : findColumn(table, part.text);
    return table === undefined || column === undefined ? undefined : {kind: 'column', span, table, column};
  }
  const owners = mentioned.flatMap(({table}) => {
    const column = findColumn(table, part.text);
    return column === undefined ? [] : [{table, column}];
  });
  const [only] = owners;
  return owners.length === 1 && only !== undefined ? {kind: 'column', span, ...only} : undefined;
}

/** The table a query names by `name`: its alias, its whole name, or its last part, as SQL allows. */
function findQualifiedTable(name: string, mentioned: readonly MentionedTable[]): SqlTableRead | undefined {
  const wanted = name.toLowerCase();
  return mentioned.find(
    ({table, alias}) =>
      alias?.toLowerCase() === wanted ||
      table.name.toLowerCase() === wanted ||
      table.name.split('.').at(-1)?.toLowerCase() === wanted
  )?.table;
}

function findColumn(table: SqlTableRead, name: string): ResultColumn | undefined {
  return table.columns?.find(column => column.name.toLowerCase() === name.toLowerCase());
}

/** The parts of the dotted name `offset` is in or at the end of. */
function readChainAt(blanked: string, offset: number): readonly NamePart[] {
  const chain = [...blanked.matchAll(NAME_CHAIN_PATTERN)].find(match =>
    checkIsInside({from: match.index, to: match.index + match[0].length}, offset)
  );
  if (chain === undefined) {
    return [];
  }
  return [...chain[0].matchAll(NAME_PART_PATTERN)].map(part => ({
    text: part[0],
    from: chain.index + part.index,
    to: chain.index + part.index + part[0].length
  }));
}

/**
 * The part of `cell.<cell>.<export>` the cursor is on, the same for a table and a `$` parameter. Each
 * part holds the cursor from its first character until the next part starts.
 */
function readNamePart(offset: number, cellFrom: number, exportFrom: number | undefined): SqlNamePart {
  if (offset < cellFrom) {
    return 'catalog';
  }
  return exportFrom !== undefined && offset >= exportFrom ? 'export' : 'cell';
}

/** A mention's name without its alias. */
function readNameSpan(mention: SqlTableMention): CellSpan {
  const last = mention.parts.at(-1);
  return {from: mention.from, to: last === undefined ? mention.to : last.from + last.text.length};
}

function checkIsInside(span: CellSpan, offset: number): boolean {
  return span.from <= offset && offset <= span.to;
}

function describeColumns(columns: readonly ResultColumn[] | undefined): string {
  if (columns === undefined) {
    return 'Its columns aren’t known yet.';
  }
  const listed = columns.map(column => `\`${column.name}\` ${describeType(column)}`).join(', ');
  return columns.length === 0 ? 'It has no columns.' : `Columns: ${listed}.`;
}

function describeType(column: ResultColumn): string {
  return column.hasBlank ? `${TYPE_NAMES[column.type]}, may be blank` : TYPE_NAMES[column.type];
}

function describeColumnRename(column: string, table: SqlTableRead): string {
  switch (table.cell.language) {
    case 'data':
      return `Rename \`${column}\` in the header of data cell \`${table.cell.name}\`.`;
    case 'sql':
      return `Rename \`${column}\` with \`as\` in the query of cell \`${table.cell.name}\`.`;
    default:
      return `Rename \`${column}\` where cell \`${table.cell.name}\` makes its rows.`;
  }
}

function joinHover(paragraphs: readonly (string | undefined)[]): string {
  return paragraphs
    .map(paragraph => paragraph?.trim())
    .filter(paragraph => paragraph !== undefined && paragraph !== '')
    .join('\n\n');
}
