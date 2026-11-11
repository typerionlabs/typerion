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

import {computeTablePoints} from '#/lib/chartPickAdmission.ts';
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

/**
 * `picked` holds the row positions a reader's picks resolved to, for a table they select from, which a
 * query `withPicks` answers with.
 */
export function queryTableData(data: TableData, query: TableQuery, picked?: ReadonlySet<number>): TablePage {
  const isPlainPage =
    query.search.trim() === '' &&
    query.filters.length === 0 &&
    query.sorting.length === 0 &&
    query.withRowIds === undefined &&
    query.withPicks === undefined &&
    query.pointProjection === undefined;
  if (isPlainPage) {
    const start = query.pageIndex * query.pageSize;
    const length = Math.max(0, Math.min(query.pageSize, data.rowCount - start));
    return {
      tableId: data.tableId,
      rowCount: data.rowCount,
      rows: Array.from({length}, (_, offset) => computePageRow(readRow(data, start + offset)))
    };
  }
  const index = computeColumnIndex(data);
  const kept = keepRows(data, query, index, query.pointProjection?.only);
  const sorting = query.sorting.flatMap(({column, isDescending}) => {
    const position = index.get(column);
    return position === undefined ? [] : [{position, direction: isDescending ? -1 : 1}];
  });
  const sorted = sorting.length === 0 ? kept : sortRows(data, kept, sorting);
  const start = query.pageIndex * query.pageSize;
  const shown = sorted.slice(start, start + query.pageSize);
  const page = {
    rows: shown.map(rowIndex => computePageRow(readRow(data, rowIndex))),
    rowCount: sorted.length,
    tableId: data.tableId
  };
  const askedPicks = query.withPicks === undefined ? undefined : picked;
  const projected = addPointProjection(page, shown, sorted, query.pointProjection);
  const withPicks = addPicks(projected, {shown, sorted, picked: askedPicks});
  if (query.withRowIds === undefined) {
    return withPicks;
  }
  const keyIndex = computeKeyIndex(data.columns, query.withRowIds.key);
  const readId = (rowIndex: number): string =>
    computeRowId(
      data.columns.map((_, column) =>
        keyIndex === undefined || column === keyIndex ? data.readCell(rowIndex, column) : undefined
      ),
      keyIndex
    );
  const withPageIds = {...withPicks, pageRowIds: shown.map(readId)};
  const rowIds = sorted.slice(0, MAX_ROW_IDS + 1).map(readId);
  return checkAreRowIdsWithinCaps(rowIds) ? {...withPageIds, rowIds} : withPageIds;
}

/*
 * Helpers.
 */

/**
 * The positions of the rows the search and filters keep, in the table's own order, or `undefined` when
 * a filter names a column the table lacks. A query passes over such a filter, but a pick that did would
 * take rows the reader never meant.
 */
export function listMatchingRows(
  data: TableData,
  filter: Pick<TableQuery, 'search' | 'filters'>
): readonly number[] | undefined {
  const index = computeColumnIndex(data);
  if (filter.filters.some(({column}) => !index.has(column))) {
    return undefined;
  }
  return keepRows(data, filter, index);
}

/** A row as a page shows it: a missing value as empty, and a long text cut to its cap. */
export function computePageRow(row: readonly (string | undefined)[]): string[] {
  return row.map(text => {
    const shown = text ?? '';
    return shown.length > MAX_CELL_TEXT_LENGTH ? `${shown.slice(0, MAX_CELL_TEXT_LENGTH)}${ELLIPSIS}` : shown;
  });
}

function addPointProjection(
  page: TablePage,
  shown: readonly number[],
  sorted: readonly number[],
  projection: TableQuery['pointProjection']
): TablePage {
  if (projection === undefined) {
    return page;
  }
  const pagePoints = shown.map(index => ({series: 0, index}));
  const rowPoints = computeTablePoints(sorted, pagePoints);
  if (rowPoints === undefined) {
    return {...page, pagePoints};
  }
  return {...page, pagePoints, rowPoints};
}

/** A query that didn't ask, or a table no reader selects from, has no picks to answer with. */
function addPicks(
  page: TablePage,
  rows: {
    readonly shown: readonly number[];
    readonly sorted: readonly number[];
    readonly picked: ReadonlySet<number> | undefined;
  }
): TablePage {
  const {shown, sorted, picked} = rows;
  if (picked === undefined) {
    return page;
  }
  return {
    ...page,
    pagePicked: shown.map(rowIndex => picked.has(rowIndex)),
    pickedCount: {kept: sorted.filter(rowIndex => picked.has(rowIndex)).length, total: picked.size}
  };
}
function readRow(data: TableData, row: number): readonly (string | undefined)[] {
  return data.columns.map((_, column) => data.readCell(row, column));
}

function computeColumnIndex(data: TableData): ReadonlyMap<string, number> {
  return new Map(data.columns.map((column, position) => [column.name, position]));
}

function keepRows(
  data: TableData,
  query: Pick<TableQuery, 'search' | 'filters'>,
  index: ReadonlyMap<string, number>,
  only?: readonly {readonly series: number; readonly index: number}[]
): readonly number[] {
  const needle = query.search.trim().toLowerCase();
  const filters = query.filters.flatMap(filter => {
    const position = index.get(filter.column);
    return position === undefined ? [] : [{position, filter}];
  });
  const kept: number[] = [];
  const restricted = readRestriction(only);
  for (let rowIndex = 0; rowIndex < data.rowCount; rowIndex += 1) {
    if (restricted !== undefined && !restricted.has(rowIndex)) {
      continue;
    }
    const isFound =
      needle === '' || data.columns.some((_, column) => checkHolds(data.readCell(rowIndex, column), needle));
    if (isFound && filters.every(({position, filter}) => checkPasses(data, rowIndex, position, filter))) {
      kept.push(rowIndex);
    }
  }
  return kept;
}

function readRestriction(
  only: readonly {readonly series: number; readonly index: number}[] | undefined
): ReadonlySet<number> | undefined {
  if (only === undefined) {
    return undefined;
  }
  const indices = new Set<number>();
  for (const point of only) {
    indices.add(point.index);
  }
  return indices;
}

function sortRows(data: TableData, kept: readonly number[], sorting: readonly Sort[]): readonly number[] {
  const lowered = new Map<number, ReadonlyMap<number, string | undefined>>();
  const readLowered = (position: number): ReadonlyMap<number, string | undefined> => {
    const known = lowered.get(position);
    if (known !== undefined) {
      return known;
    }
    const column = new Map(kept.map(row => [row, data.readCell(row, position)?.toLowerCase()]));
    lowered.set(position, column);
    return column;
  };
  const compareBy = ({position, direction}: Sort, a: number, b: number): number => {
    if (data.columns[position]?.align !== 'end') {
      const texts = readLowered(position);
      return compareMissingLast(texts.get(a), texts.get(b), direction, compareCodePoints);
    }
    return compareMissingLast(
      data.readNumber(a, position),
      data.readNumber(b, position),
      direction,
      compareNumbers
    );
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
    return needle === '' || checkHolds(data.readCell(rowIndex, position), needle);
  }
  const value = data.readNumber(rowIndex, position);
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
