/*
 * Which SQL queries DuckDB may check before they run, and against what. A check binds the query against
 * empty tables of the columns each table declares, so it only ever sees a single `SELECT` whose every
 * relation is a table whose columns are known without running anything. Anything this can't fully
 * account for, such as a table function, a file or URL, a subquery in `from`, a CTE or a second
 * statement, isn't checked, since binding it could read a file or fetch a URL.
 */

import type {Cell, ResultColumn} from '@typerionlabs/format';
import {
  blankSqlStringsAndComments,
  computeSqlTableName,
  listSqlTableMentions
} from '@typerionlabs/format/cells';
import {readDataTable} from '@typerionlabs/format/data';
import {isDataCell, isQueryCell} from '@typerionlabs/format/languages';

/*
 * Types.
 */

/** A query and each table it reads, by the name it writes, with the columns that table declares. */
export type SqlCheckRequest = {
  readonly source: string;
  readonly tables: Readonly<Record<string, readonly ResultColumn[]>>;
};

/*
 * Constants.
 */

const STATEMENT_START = /^\s*select\b/i;

const TRAILING_SEMICOLON = /;\s*$/;

const TABLE_KEYWORD = /\b(?:from|join)\b\s*/gi;

/** The `as` that may come before a relation's alias. */
const AFTER_RELATION = /^\s*(?:as\s+)?/i;

/*
 * Helpers.
 */

/**
 * The check a SQL cell's query may have, or none when the query isn't a single `SELECT` that reads only
 * tables above it whose columns are known before they run: a data cell's, or a SQL cell's stored ones.
 */
export function computeSqlCheckRequest(
  cells: readonly Cell[],
  cellName: string
): SqlCheckRequest | undefined {
  const index = cells.findIndex(cell => cell.name === cellName);
  const cell = cells[index];
  if (!isQueryCell(cell)) {
    return undefined;
  }
  const blanked = blankSqlStringsAndComments(cell.source).replace(TRAILING_SEMICOLON, '');
  if (!STATEMENT_START.test(blanked) || blanked.includes(';')) {
    return undefined;
  }
  const mentions = listSqlTableMentions(cell.source);
  if (mentions.length === 0 || !checkHasOnlyListedRelations(blanked, mentions)) {
    return undefined;
  }
  const known = readKnownTables(cells.slice(0, index));
  const tables = mentions.flatMap(mention => {
    const name = mention.parts.map(part => part.text).join('.');
    const columns = known.get(name.toLowerCase());
    return columns === undefined ? [] : [[name, columns] as const];
  });
  if (tables.length !== mentions.length) {
    return undefined;
  }
  return {source: cell.source, tables: Object.fromEntries(tables)};
}

/**
 * Whether every `from` and `join` starts a list of the mentions core's reader found, and no list goes
 * on to something it didn't, such as `, read_csv(…)` or a quoted file name.
 */
function checkHasOnlyListedRelations(
  blanked: string,
  mentions: ReturnType<typeof listSqlTableMentions>
): boolean {
  const starts = new Set(mentions.map(mention => mention.from));
  const listStarts = [...blanked.matchAll(TABLE_KEYWORD)].map(match => match.index + match[0].length);
  if (!listStarts.every(start => starts.has(start))) {
    return false;
  }
  return mentions.every(mention => {
    const afterName = blanked.slice(mention.to).replace(AFTER_RELATION, '');
    const afterAlias =
      mention.alias === undefined ? afterName : afterName.slice(mention.alias.length).trimStart();
    if (afterAlias.startsWith('(')) {
      return false;
    }
    if (!afterAlias.startsWith(',')) {
      return true;
    }
    const nextStart = blanked.length - afterAlias.slice(1).trimStart().length;
    return starts.has(nextStart);
  });
}

/**
 * The tables above whose columns are known before they run, by lowercase name. A column whose type is
 * `other`, or a data column that doesn't read, leaves its table unknown, since a stand-in would guess.
 */
function readKnownTables(cells: readonly Cell[]): ReadonlyMap<string, readonly ResultColumn[]> {
  return new Map(
    cells.flatMap(cell => {
      const name = `cell.${computeSqlTableName(cell.name)}`.toLowerCase();
      const columns = readKnownColumns(cell);
      return columns === undefined ? [] : [[name, columns] as const];
    })
  );
}

function readKnownColumns(cell: Cell): readonly ResultColumn[] | undefined {
  if (isQueryCell(cell)) {
    return checkIsKnown(cell.columns) ? cell.columns : undefined;
  }
  if (!isDataCell(cell)) {
    return undefined;
  }
  const {columns} = readDataTable(cell);
  if (columns.some(column => !column.isValid)) {
    return undefined;
  }
  const declared = columns.map(({name, valueType, hasBlank}) => ({name, type: valueType, hasBlank}));
  return checkIsKnown(declared) ? declared : undefined;
}

/** Columns a stand-in can have: some, none of type `other`, and no two names alike, as SQL compares them. */
function checkIsKnown(columns: readonly ResultColumn[] | undefined): columns is readonly ResultColumn[] {
  if (columns === undefined || columns.length === 0 || columns.some(column => column.type === 'other')) {
    return false;
  }
  return new Set(columns.map(column => column.name.toLowerCase())).size === columns.length;
}
