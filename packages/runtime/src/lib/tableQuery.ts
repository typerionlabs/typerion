/*
 * One page of a table as a reader asked for it, answered the same way by every engine:
 *
 * - The search keeps rows where any cell's text holds it, ignoring case, and a text filter does the
 *   same for one column. A missing value holds no text.
 * - A range filter keeps rows whose number lies between its ends, both included, and never a missing
 *   value.
 * - A number column sorts by value. Any other column sorts by its text, ignoring case, by code point.
 *   Missing values sort last in either direction, and rows that tie keep their order.
 */

import {computeKeyIndex, computeRowId} from '#/lib/tableRowIds.ts';
import {MAX_CELL_TEXT_LENGTH, MAX_ROW_IDS, MAX_ROW_IDS_LENGTH} from '#/schemas/tables.ts';
import type {TableData, TablePage, TableQuery} from '#/schemas/tables.ts';

/*
 * Types.
 */

type ColumnFilter = TableQuery['filters'][number];

type Sort = {readonly position: number; readonly direction: number};

/*
 * Constants.
 */

const ELLIPSIS = '…';

/** The last code point one UTF-16 unit holds. Past it a code point takes two. */
const LAST_SINGLE_UNIT = 0xffff;

export function queryTableData(data: TableData, query: TableQuery): TablePage {
  const index = new Map(data.columns.map((column, position) => [column.name, position]));
  const kept = keepRows(data, query, index);
  const sorting = query.sorting.flatMap(({column, isDescending}) => {
    const position = index.get(column);
    return position === undefined ? [] : [{position, direction: isDescending ? -1 : 1}];
  });
  const sorted = sorting.length === 0 ? kept : sortRows(data, kept, sorting);
  const start = query.pageIndex * query.pageSize;
  const shown = sorted.slice(start, start + query.pageSize);
  const page = {
    rows: shown.map(rowIndex => computePageRow(data.rows[rowIndex] ?? [])),
    rowCount: sorted.length,
    tableId: data.tableId
  };
  if (query.withRowIds === undefined) {
    return page;
  }
  const keyIndex = computeKeyIndex(data.columns, query.withRowIds.key);
  const readId = (rowIndex: number): string => computeRowId(data.rows[rowIndex] ?? [], keyIndex);
  const withPageIds = {...page, pageRowIds: shown.map(readId)};
  const rowIds = sorted.slice(0, MAX_ROW_IDS + 1).map(readId);
  return checkAreRowIdsWithinCaps(rowIds) ? {...withPageIds, rowIds} : withPageIds;
}

/*
 * Helpers.
 */

/** A row as a page shows it: a missing value as empty, and a long text cut to its cap. */
export function computePageRow(row: readonly (string | undefined)[]): string[] {
  return row.map(text => {
    const shown = text ?? '';
    return shown.length > MAX_CELL_TEXT_LENGTH ? `${shown.slice(0, MAX_CELL_TEXT_LENGTH)}${ELLIPSIS}` : shown;
  });
}

function keepRows(data: TableData, query: TableQuery, index: ReadonlyMap<string, number>): readonly number[] {
  const needle = query.search.trim().toLowerCase();
  const filters = query.filters.flatMap(filter => {
    const position = index.get(filter.column);
    return position === undefined ? [] : [{position, filter}];
  });
  return data.rows.flatMap((row, rowIndex) => {
    const isFound = needle === '' || row.some(text => checkHolds(text, needle));
    const isKept =
      isFound && filters.every(({position, filter}) => checkPasses(data, rowIndex, position, filter));
    return isKept ? [rowIndex] : [];
  });
}

function sortRows(data: TableData, kept: readonly number[], sorting: readonly Sort[]): readonly number[] {
  const lowered = new Map<number, readonly (string | undefined)[]>();
  const readLowered = (position: number): readonly (string | undefined)[] => {
    const known = lowered.get(position);
    if (known !== undefined) {
      return known;
    }
    const column = data.rows.map(row => row[position]?.toLowerCase());
    lowered.set(position, column);
    return column;
  };
  const compareBy = ({position, direction}: Sort, a: number, b: number): number => {
    const numbers = data.numbers[position];
    if (numbers === undefined) {
      const texts = readLowered(position);
      return compareMissingLast(texts[a], texts[b], direction, compareCodePoints);
    }
    return compareMissingLast(numbers[a], numbers[b], direction, compareNumbers);
  };
  return kept.toSorted((a, b) => {
    for (const sort of sorting) {
      const order = compareBy(sort, a, b);
      if (order !== 0) {
        return order;
      }
    }
    return 0;
  });
}

/** Past either cap a page carries no identities rather than some of them. */
function checkAreRowIdsWithinCaps(rowIds: readonly string[]): boolean {
  return (
    rowIds.length <= MAX_ROW_IDS &&
    rowIds.reduce((total, rowId) => total + rowId.length, 0) <= MAX_ROW_IDS_LENGTH
  );
}

function checkHolds(text: string | undefined, needle: string): boolean {
  return text !== undefined && text.toLowerCase().includes(needle);
}

function checkPasses(data: TableData, rowIndex: number, position: number, filter: ColumnFilter): boolean {
  if (filter.kind === 'text') {
    const needle = filter.contains.trim().toLowerCase();
    return needle === '' || checkHolds(data.rows[rowIndex]?.[position], needle);
  }
  const value = data.numbers[position]?.[rowIndex];
  return (
    value !== undefined &&
    (filter.min === undefined || value >= filter.min) &&
    (filter.max === undefined || value <= filter.max)
  );
}

/** Missing values last whichever way the column sorts, and the rest by `compare` in `direction`. */
function compareMissingLast<T>(
  a: T | undefined,
  b: T | undefined,
  direction: number,
  compare: (a: T, b: T) => number
): number {
  if (a === undefined || b === undefined) {
    return Number(a === undefined) - Number(b === undefined);
  }
  return compare(a, b) * direction;
}

/** Equal numbers tie, infinities too, so the next column decides. */
function compareNumbers(a: number, b: number): number {
  return Number(a > b) - Number(a < b);
}

/**
 * Text by code point, as Python and Polars compare it. JavaScript's own `<` compares UTF-16 units,
 * which puts a character past U+FFFF before one in U+E000 to U+FFFF.
 */
function compareCodePoints(a: string, b: string): number {
  // `let` for the walk through both strings, one code point at a time, which copies neither.
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = a.codePointAt(i) ?? 0;
    const y = b.codePointAt(j) ?? 0;
    if (x !== y) {
      return x - y;
    }
    i += x > LAST_SINGLE_UNIT ? 2 : 1;
    j += y > LAST_SINGLE_UNIT ? 2 : 1;
  }
  return a.length - i - (b.length - j);
}
