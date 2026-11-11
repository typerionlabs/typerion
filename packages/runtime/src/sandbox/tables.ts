/*
 * Rows of objects as a table: a column per key, in the order the rows first name them, each cell as its
 * text, and a column whose values are all numbers as a number column, aligned to the end. The whole
 * table stays with the cell, and its display carries the first page.
 */

import {computePageRow} from '#/lib/tableQuery.ts';
import {computeKeyIndex, computeRowId} from '#/lib/tableRowIds.ts';
import {
  attachTableColumns,
  describeTableColumns,
  listTableColumnNames,
  readTableColumns
} from '#/sandbox/tableColumns.ts';
import type {DisplayValue} from '#/schemas/displays.ts';
import {FIRST_PAGE_SIZE} from '#/schemas/tables.ts';
import type {TableData, TableSelection} from '#/schemas/tables.ts';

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
  /** Captured display values, cloneable without rereading the authored objects. */
  readonly capturedRows: readonly TableRow[];
} {
  const checked = checkTableRows(rows);
  const declared = readTableColumns(checked);
  if (declared === undefined) {
    listTableColumnNames(checked);
  }
  const declaredNames = declared?.map(column => column.name);
  const authorRows = [...checked];
  const backing = authorRows.map(row =>
    Object.fromEntries((declaredNames ?? Object.keys(row)).map(name => [name, readOwnValue(row, name)]))
  );
  const columnTypes = declared ?? describeTableColumns(backing) ?? [];
  const columns = columnTypes.map(column => ({
    name: column.name,
    align: column.type === 'number' ? ('end' as const) : ('start' as const)
  }));
  // One display backing keeps primitive values raw and captures mutable cells as their display text.
  for (const row of backing) {
    for (const name of Object.keys(row)) {
      const value = row[name];
      if (!checkIsPlain(value)) {
        row[name] = formatCell(value);
      }
    }
  }
  const tableId = tableCount.next;
  tableCount.next += 1;
  return {
    data: {
      tableId,
      columns,
      rowCount: backing.length,
      readCell: (row, column) => formatCell(readOwnValue(backing[row] ?? {}, columns[column]?.name ?? '')),
      readNumber: (row, column) => {
        if (columns[column]?.align !== 'end') {
          return undefined;
        }
        return readNumber(readOwnValue(backing[row] ?? {}, columns[column]?.name ?? ''));
      }
    },
    rows: attachTableColumns(authorRows, columnTypes),
    capturedRows: attachTableColumns(backing, columnTypes)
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
  const firstRows = Array.from({length: Math.min(data.rowCount, FIRST_PAGE_SIZE)}, (_, row) =>
    data.columns.map((_, column) => data.readCell(row, column))
  );
  const display = {
    kind: 'table' as const,
    columns: [...data.columns],
    rows: firstRows.map(computePageRow),
    rowCount: data.rowCount,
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

function readOwnValue(row: TableRow, name: string): unknown {
  return Object.hasOwn(row, name) ? row[name] : undefined;
}

function checkIsRow(value: unknown): value is TableRow {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
