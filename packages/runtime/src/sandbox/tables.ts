/*
 * Rows of objects as a table: a column per key, in the order the rows first name them, each cell as its
 * text, and a column whose values are all numbers as a number column, aligned to the end. The whole
 * table stays with the cell, and its display carries the first page.
 */

import {computePageRow} from '#/lib/tableQuery.ts';
import {computeKeyIndex, computeRowId} from '#/lib/tableRowIds.ts';
import type {DisplayValue} from '#/schemas/displays.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {FIRST_PAGE_SIZE, MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';
import type {TableColumn, TableData, TableSelection} from '#/schemas/tables.ts';

/*
 * Types.
 */

export type TableRow = Readonly<Record<string, unknown>>;

/*
 * Constants.
 */

/** Values whose text is their own. */
const PLAIN_TYPES: ReadonlySet<string> = new Set(['string', 'number', 'boolean', 'bigint']);

/** What an ISO moment ends with at midnight UTC. */
const MIDNIGHT_UTC = 'T00:00:00.000Z';

/** Counts every table the runtime makes, so each is told from the cell's earlier ones. */
const tableCount = {next: 0};

/**
 * Each value is a row's own property, never one it inherits, such as `constructor` or `toString`.
 * @sideEffect Counts the table.
 * @throws In the author's words, for rows that aren't objects, or more columns than a table shows.
 */
export function computeTableData(rows: unknown): {
  readonly data: TableData;
  readonly rows: readonly TableRow[];
} {
  const checked = checkTableRows(rows);
  const columns = computeTableColumns(checked);
  const tableId = tableCount.next;
  tableCount.next += 1;
  return {
    data: {
      tableId,
      columns,
      rows: checked.map(row => columns.map(column => formatCell(readOwnValue(row, column.name)))),
      numbers: columns.map(column =>
        column.align === 'end' ? checked.map(row => readNumber(readOwnValue(row, column.name))) : undefined
      )
    },
    rows: checked
  };
}

/*
 * Helpers.
 */

/** A table's display: its columns, its first page, how many rows it has in all, and how it selects. */
export function computeTableDisplay(
  data: TableData,
  selection: TableSelection | undefined
): Extract<DisplayValue, {readonly kind: 'table'}> {
  const firstRows = data.rows.slice(0, FIRST_PAGE_SIZE);
  const display = {
    kind: 'table' as const,
    columns: [...data.columns],
    rows: firstRows.map(computePageRow),
    rowCount: data.rows.length,
    tableId: data.tableId
  };
  if (selection === undefined) {
    return display;
  }
  const keyIndex = computeKeyIndex(data.columns, selection.key);
  return {...display, selection, pageRowIds: firstRows.map(row => computeRowId(row, keyIndex))};
}

function checkTableRows(rows: unknown): readonly TableRow[] {
  if (!Array.isArray(rows) || !rows.every(checkIsRow)) {
    throw new TypeError('table takes an array of rows, each an object of column names to values.');
  }
  return rows;
}

function computeTableColumns(rows: readonly TableRow[]): readonly TableColumn[] {
  const names = [...new Set(rows.flatMap(row => Object.keys(row)))];
  if (names.length > MAX_TABLE_COLUMNS) {
    throw new RangeError(
      `A table shows at most ${MAX_TABLE_COLUMNS} columns, and these rows have ${names.length}.`
    );
  }
  const long = names.find(name => name.length > MAX_TEXT_LENGTH);
  if (long !== undefined) {
    throw new RangeError(`A table's column name holds at most ${MAX_TEXT_LENGTH} characters.`);
  }
  return names.map(name => ({name, align: checkIsNumericColumn(rows, name) ? 'end' : 'start'}));
}

function readOwnValue(row: TableRow, name: string): unknown {
  return Object.hasOwn(row, name) ? row[name] : undefined;
}

function checkIsRow(value: unknown): value is TableRow {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkIsNumericColumn(rows: readonly TableRow[], name: string): boolean {
  const values = rows
    .map(row => readOwnValue(row, name))
    .filter(value => value !== undefined && value !== null);
  return values.length > 0 && values.every(value => typeof value === 'number' || typeof value === 'bigint');
}

/** A missing value's number is `undefined`, and so is NaN, which sorts and filters as missing. */
function readNumber(value: unknown): number | undefined {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  return typeof value === 'number' && !Number.isNaN(value) ? value : undefined;
}

/** A cell's text, and `undefined` for a missing value, which shows empty, as a data frame shows one. */
function formatCell(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (value instanceof Date) {
    return formatDate(value);
  }
  return checkIsPlain(value) ? String(value) : formatJson(value);
}

function checkIsPlain(value: unknown): value is string | number | boolean | bigint {
  return PLAIN_TYPES.has(typeof value);
}

/** Anything else as its JSON, and a value JSON can't carry, such as a function, as nothing. */
function formatJson(value: unknown): string | undefined {
  try {
    return JSON.stringify(value) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * A date as its day when it falls at midnight UTC, as a typed date such as `1781-03-13` does, and
 * otherwise as the whole moment.
 */
function formatDate(value: Date): string {
  if (Number.isNaN(value.getTime())) {
    return 'Invalid Date';
  }
  const moment = value.toISOString();
  return moment.endsWith(MIDNIGHT_UTC) ? moment.slice(0, -MIDNIGHT_UTC.length) : moment;
}
