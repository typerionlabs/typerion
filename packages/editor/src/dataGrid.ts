/*
 * The data grid's model, apart from its DOM: a table as records, a selection by data indices, the moves
 * keys make, and the edits that change the table. Everything works on row and column indices, never on
 * rendered rows, since the grid renders only the rows in view.
 */

import type {CellEdit} from '@typerionlabs/compiler';
import type {DataColumnType} from '@typerionlabs/format';
import {normalizeCheckbox, parseCsv} from '@typerionlabs/format/data';
import type {DataSettings, DataTable} from '@typerionlabs/format/data';

/*
 * Types.
 */

/** The header row, then data rows padded to its width without discarding authored overflow fields. */
export type GridRecords = readonly (readonly string[])[];

/** A cell of the grid. `row` is a data row from 0, or `HEADER_ROW` for a column's name. */
export type GridPosition = {readonly row: number; readonly column: number};

/** A range from where it started to where it reaches now, which is the focused cell. */
export type GridSelection = {readonly anchor: GridPosition; readonly focus: GridPosition};

/** The keys that move the focus, with Shift extending the selection rather than moving it. */
export type GridMove =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'next'
  | 'previous'
  | 'row-start'
  | 'row-end'
  | 'page-up'
  | 'page-down'
  | 'grid-start'
  | 'grid-end';

/** Where a move that ends an edit lands: on a cell already there, or on a row it adds at the end. */
export type GridAdvance =
  | {readonly kind: 'move'; readonly position: GridPosition}
  | {readonly kind: 'grow'; readonly position: GridPosition};

/** One state of the table the grid can return to. */
export type GridSnapshot = {readonly source: string; readonly columns: DataSettings};

/** Past states, the newest last, and states undone, the next redo last. */
export type GridHistory = {
  readonly past: readonly GridSnapshot[];
  readonly future: readonly GridSnapshot[];
};

/*
 * Constants.
 */

/** The row of column names, above the first data row. */
export const HEADER_ROW = -1;

/** How many states undo keeps, so a long session doesn't hold every version of a large table. */
const HISTORY_LIMIT = 100;

const NAME_PREFIX = 'column';

/*
 * Helpers.
 */

/** Where the focus lands after `move`, kept inside the grid. `pageRows` is how many rows a page holds. */
export function moveFocus(
  position: GridPosition,
  move: GridMove,
  rowCount: number,
  columnCount: number,
  pageRows: number
): GridPosition {
  const lastRow = rowCount - 1;
  const lastColumn = columnCount - 1;
  const clamp = (row: number, column: number): GridPosition => ({
    row: Math.min(Math.max(row, HEADER_ROW), Math.max(lastRow, HEADER_ROW)),
    column: Math.min(Math.max(column, 0), Math.max(lastColumn, 0))
  });
  const {row, column} = position;
  switch (move) {
    case 'up':
      return clamp(row - 1, column);
    case 'down':
      return clamp(row + 1, column);
    case 'left':
      return clamp(row, column - 1);
    case 'right':
      return clamp(row, column + 1);
    case 'next':
      return column < lastColumn ? clamp(row, column + 1) : clamp(row + 1, row < lastRow ? 0 : column);
    case 'previous':
      return column > 0 ? clamp(row, column - 1) : clamp(row - 1, row > HEADER_ROW ? lastColumn : 0);
    case 'row-start':
      return clamp(row, 0);
    case 'row-end':
      return clamp(row, lastColumn);
    case 'page-up':
      return clamp(row - pageRows, column);
    case 'page-down':
      return clamp(row + pageRows, column);
    case 'grid-start':
      return clamp(HEADER_ROW, 0);
    case 'grid-end':
      return clamp(lastRow, lastColumn);
  }
}

/**
 * Where Enter (`down`) or Tab (`next`) goes from `position`. Past the last row, either one grows the
 * table by a row, as a spreadsheet does, with Enter keeping the column and Tab starting the row. The
 * header counts as the last row of a table with none.
 */
export function computeAdvance(
  position: GridPosition,
  move: 'down' | 'next',
  rowCount: number,
  columnCount: number
): GridAdvance {
  const isLastRow = position.row === rowCount - 1;
  if (move === 'down' && isLastRow) {
    return {kind: 'grow', position: {row: rowCount, column: position.column}};
  }
  if (move === 'next' && isLastRow && position.column === columnCount - 1) {
    return {kind: 'grow', position: {row: rowCount, column: 0}};
  }
  return {kind: 'move', position: moveFocus(position, move, rowCount, columnCount, 0)};
}

/** Whether data row `row` is there and holds no value at all. */
export function checkIsBlankRow(records: GridRecords, row: number): boolean {
  const record = records[row + 1];
  return record !== undefined && row >= 0 && record.every(value => value === '');
}

/** The move a key makes in the grid, or `undefined` for a key that doesn't move. */
export function readMove(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey'>
): GridMove | undefined {
  const {key, shiftKey} = event;
  const isModified = event.ctrlKey || event.metaKey;
  if (key === 'Tab') {
    return shiftKey ? 'previous' : 'next';
  }
  if (key === 'Home') {
    return isModified ? 'grid-start' : 'row-start';
  }
  if (key === 'End') {
    return isModified ? 'grid-end' : 'row-end';
  }
  switch (key) {
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    case 'PageUp':
      return 'page-up';
    case 'PageDown':
      return 'page-down';
    default:
      return undefined;
  }
}

export function computeRange(selection: GridSelection): {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
} {
  const {anchor, focus} = selection;
  return {
    top: Math.min(anchor.row, focus.row),
    bottom: Math.max(anchor.row, focus.row),
    left: Math.min(anchor.column, focus.column),
    right: Math.max(anchor.column, focus.column)
  };
}

export function checkIsInRange(range: ReturnType<typeof computeRange>, row: number, column: number): boolean {
  return row >= range.top && row <= range.bottom && column >= range.left && column <= range.right;
}

/** A value of the grid, the header's names at `HEADER_ROW`. */
export function readCell(records: GridRecords, row: number, column: number): string {
  return records[row + 1]?.[column] ?? '';
}

/**
 * The values a selection holds, row by row, each with its
 * column, for the status line. The header's names are not values.
 */
export function listSelectedCells(
  records: GridRecords,
  selection: GridSelection
): readonly {readonly value: string; readonly column: number}[] {
  const range = computeRange(selection);
  const rows = Array.from(
    {length: range.bottom - Math.max(range.top, 0) + 1},
    (_, index) => Math.max(range.top, 0) + index
  );
  return rows.flatMap(row =>
    Array.from({length: range.right - range.left + 1}, (_, index) => ({
      value: readCell(records, row, range.left + index),
      column: range.left + index
    }))
  );
}

/** The selection's values as rows of fields, the header's names included, for the clipboard. */
export function copyRange(records: GridRecords, selection: GridSelection): readonly (readonly string[])[] {
  const range = computeRange(selection);
  return Array.from({length: range.bottom - range.top + 1}, (_, rowOffset) =>
    Array.from({length: range.right - range.left + 1}, (_, columnOffset) =>
      readCell(records, range.top + rowOffset, range.left + columnOffset)
    )
  );
}

/** The table with one value set. */
export function setCell(records: GridRecords, row: number, column: number, value: string): GridRecords {
  const index = row + 1;
  const record = records[index];
  return record === undefined ? records : records.with(index, record.with(column, value));
}

/** The table with every value in the range blanked. A column's name stays, since a column needs one. */
export function clearRange(records: GridRecords, selection: GridSelection): GridRecords {
  const range = computeRange(selection);
  return records.map((record, index) =>
    index - 1 < Math.max(range.top, 0) || index - 1 > range.bottom || index === 0
      ? record
      : record.map((value, column) => (column >= range.left && column <= range.right ? '' : value))
  );
}

/** The widest row, even when the block has more rows than a native call can accept. */
export function computeBlockWidth(block: readonly (readonly string[])[]): number {
  let width = 0;
  for (const row of block) {
    width = Math.max(width, row.length);
  }
  return width;
}

/**
 * The table with a block of values written from `at`, growing it with rows and columns as the block
 * needs. New columns are named for their place, which the author renames.
 */
export function pasteBlock(
  records: GridRecords,
  at: GridPosition,
  block: readonly (readonly string[])[]
): GridRecords {
  const width = computeBlockWidth(block);
  const header = records[0] ?? [];
  const columnCount = Math.max(header.length, at.column + width);
  const grownHeader = [...header];
  const taken = new Set(header);
  let nextName = header.length + 1;
  while (grownHeader.length < columnCount) {
    const name = `${NAME_PREFIX}${nextName}`;
    nextName += 1;
    if (!taken.has(name)) {
      grownHeader.push(name);
    }
  }
  const rowCount = Math.max(records.length - 1, at.row + block.length);
  const grown: GridRecords = [
    grownHeader,
    ...Array.from({length: rowCount}, (_, row) => {
      const record = records[row + 1] ?? [];
      return Array.from({length: Math.max(columnCount, record.length)}, (_, column) => record[column] ?? '');
    })
  ];
  return grown.map((record, index) => {
    const blockRow = block[index - 1 - at.row];
    if (blockRow === undefined) {
      return record;
    }
    return record.map((value, column) => blockRow[column - at.column] ?? value);
  });
}

/** The table with an empty row inserted before data row `at`. */
export function insertRow(records: GridRecords, at: number): GridRecords {
  const width = records[0]?.length ?? 0;
  return records.toSpliced(
    at + 1,
    0,
    Array.from({length: width}, () => '')
  );
}

/** Reject wider rows before changing anything; shorter rows can retain all their values when padded. */
export function insertRows(
  records: GridRecords,
  at: number,
  rows: readonly (readonly string[])[]
):
  | GridRecords
  | {readonly problem: {readonly row: number; readonly actual: number; readonly expected: number}} {
  const width = records[0]?.length ?? 0;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row !== undefined && row.length > width) {
      return {problem: {row: index + 1, actual: row.length, expected: width}};
    }
  }
  const position = Math.trunc(at + 1);
  const start = Number.isNaN(position) ? 0 : position;
  const insertion = start < 0 ? Math.max(records.length + start, 0) : Math.min(start, records.length);
  return Array.from({length: records.length + rows.length}, (_, index) => {
    if (index >= insertion && index < insertion + rows.length) {
      const row = rows[index - insertion] as readonly string[];
      return Array.from({length: width}, (_, column) => row[column] ?? '');
    }
    return records[index < insertion ? index : index - rows.length] as readonly string[];
  });
}

/** The table without the data rows from `top` to `bottom`. */
export function deleteRows(records: GridRecords, top: number, bottom: number): GridRecords {
  return records.filter((_, index) => index === 0 || index - 1 < top || index - 1 > bottom);
}

/** The table with an empty, newly named column inserted before column `at`. */
export function insertColumn(records: GridRecords, at: number): GridRecords {
  const name = computeNewColumnName(records[0] ?? [], at);
  return records.map((record, index) => record.toSpliced(at, 0, index === 0 ? name : ''));
}

/** Deleting the last header cannot discard overflow or invent a replacement header for it. */
export function deleteColumn(records: GridRecords, at: number): GridRecords | {readonly problem: string} {
  if (records[0]?.length === 1 && at === 0) {
    if (records.some(record => record.length > 1)) {
      return {
        problem:
          'The last column cannot be deleted while rows have extra values. Repair the CSV header first to keep those values.'
      };
    }
    return [];
  }
  return records.map(record => record.toSpliced(at, 1));
}

/** Settings follow header renames without losing unrelated metadata. */
export function renameColumnSettings(columns: DataSettings, from: string, to: string): DataSettings {
  return {
    key: columns.key === from ? to : columns.key,
    set: columns.set.map(name => (name === from ? to : name)),
    types: columns.types.map(entry => (entry.name === from ? {...entry, name: to} : entry))
  };
}

/** External symbol renames share the grid's atomic source/schema history. */
export function applySourceEdits(snapshot: GridSnapshot, edits: readonly CellEdit[]): GridSnapshot {
  const source = edits
    .toSorted((left, right) => right.from - left.from)
    .reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), snapshot.source);
  const before = (parseCsv(snapshot.source).records[0] ?? []).map(field => field.value);
  const after = (parseCsv(source).records[0] ?? []).map(field => field.value);
  return {source, columns: followHeaderSettings(snapshot.columns, before, after)};
}

/** A header paste can rename several columns at once, including swapping two names. */
export function followHeaderSettings(
  columns: DataSettings,
  before: readonly string[],
  after: readonly string[]
): DataSettings {
  if (after.length < before.length) {
    return dropRemovedColumnSettings(columns, before, after);
  }
  if (before.length === after.length && before.every((name, index) => name === after[index])) {
    return columns;
  }
  const renamed = computeHeaderRenames(before, after);
  if (renamed.size === 0) {
    return columns;
  }
  return {
    key: columns.key === undefined ? undefined : (renamed.get(columns.key) ?? columns.key),
    set: columns.set.map(name => renamed.get(name) ?? name),
    types: columns.types.map(entry => ({...entry, name: renamed.get(entry.name) ?? entry.name}))
  };
}

export function dropColumnSettings(columns: DataSettings, name: string): DataSettings {
  return {
    key: columns.key === name ? undefined : columns.key,
    set: columns.set.filter(candidate => candidate !== name),
    types: columns.types.filter(entry => entry.name !== name)
  };
}

export function setColumnType(
  columns: DataSettings,
  name: string,
  type: DataColumnType | undefined
): DataSettings {
  const rest = columns.types.filter(entry => entry.name !== name);
  return {...columns, types: type === undefined ? rest : [...rest, {name, type}]};
}

export function setColumnKey(columns: DataSettings, name: string, role: 'key' | 'plain'): DataSettings {
  if (role === 'plain') {
    return {...columns, key: columns.key === name ? undefined : columns.key};
  }
  const untyped = setColumnType(columns, name, undefined);
  return {...untyped, key: name, set: untyped.set.filter(candidate => candidate !== name)};
}

export function setColumnSet(columns: DataSettings, name: string, role: 'set' | 'plain'): DataSettings {
  if (role === 'plain') {
    return {...columns, set: columns.set.filter(candidate => candidate !== name)};
  }
  const untyped = setColumnType(columns, name, undefined);
  return {
    ...untyped,
    key: untyped.key === name ? undefined : untyped.key,
    set: [...untyped.set.filter(candidate => candidate !== name), name]
  };
}

/** History with `snapshot` as the newest past state, and nothing left to redo. */
export function recordHistory(history: GridHistory, snapshot: GridSnapshot): GridHistory {
  return {past: [...history.past, snapshot].slice(-HISTORY_LIMIT), future: []};
}

/** The state undo returns to, and history after it, or `undefined` with nothing to undo. */
export function undoHistory(
  history: GridHistory,
  current: GridSnapshot
): {readonly snapshot: GridSnapshot; readonly history: GridHistory} | undefined {
  const snapshot = history.past.at(-1);
  return snapshot === undefined
    ? undefined
    : {snapshot, history: {past: history.past.slice(0, -1), future: [...history.future, current]}};
}

export function redoHistory(
  history: GridHistory,
  current: GridSnapshot
): {readonly snapshot: GridSnapshot; readonly history: GridHistory} | undefined {
  const snapshot = history.future.at(-1);
  return snapshot === undefined
    ? undefined
    : {snapshot, history: {past: [...history.past, current], future: history.future.slice(0, -1)}};
}

/** Every cell whose value holds `query`, ignoring case, in reading order. The header's names count. */
export function findMatches(records: GridRecords, query: string): readonly GridPosition[] {
  if (query === '') {
    return [];
  }
  const needle = query.toLowerCase();
  return records.flatMap((record, index) =>
    record.flatMap((value, column) =>
      value.toLowerCase().includes(needle) ? [{row: index - 1, column}] : []
    )
  );
}

/** Decoded source records, with short rows padded and all authored overflow fields retained. */
export function readRecords(table: Pick<DataTable, 'header' | 'rows'>): GridRecords {
  const header = table.header.map(field => field.value);
  return [
    header,
    ...table.rows.map(row =>
      Array.from({length: Math.max(header.length, row.length)}, (_, column) => row[column]?.value ?? '')
    )
  ];
}

/** The grid cell whose CSV field holds `offset`, or `undefined` past the table. */
export function findFieldAt(
  table: Pick<DataTable, 'header' | 'rows'>,
  offset: number
): GridPosition | undefined {
  const headerColumn = table.header.findIndex(field => field.from <= offset && offset <= field.to);
  if (headerColumn !== -1) {
    return {row: HEADER_ROW, column: headerColumn};
  }
  for (const [row, record] of table.rows.entries()) {
    const column = record.findIndex(field => field.from <= offset && offset <= field.to);
    if (column !== -1) {
      return {row, column};
    }
  }
  return undefined;
}

/**
 * The table with another's rows after its own, matched by column name. A column only the other table
 * has is added, blank in the rows already there.
 */
export function appendRecords(records: GridRecords, incoming: GridRecords): GridRecords {
  const [header = [], ...rows] = records;
  const [incomingHeader = [], ...incomingRows] = incoming;
  const added = incomingHeader.filter(name => !header.includes(name));
  const nextHeader = [...header, ...added];
  const indexByName = new Map(incomingHeader.map((name, index) => [name, index]));
  const blanks = added.map(() => '');
  return [
    nextHeader,
    ...rows.map(row => row.toSpliced(header.length, 0, ...blanks)),
    ...incomingRows.map(row => [
      ...nextHeader.map(name => {
        const index = indexByName.get(name);
        return index === undefined ? '' : (row[index] ?? '');
      }),
      ...row.slice(incomingHeader.length)
    ])
  ];
}

/**
 * The block with each value bound for a checkbox column written as `true` or `false`, so a pasted or
 * imported `yes` or `✓` is stored as the CSV keeps checkboxes. `firstColumn` is where the block starts.
 */
export function normalizeCheckboxBlock(
  block: readonly (readonly string[])[],
  firstColumn: number,
  checkboxColumns: ReadonlySet<number>
): readonly (readonly string[])[] {
  return block.map(row =>
    row.map((value, offset) => (checkboxColumns.has(firstColumn + offset) ? normalizeCheckbox(value) : value))
  );
}

/** The columns' settings for the columns a header still has, so a replaced table keeps what applies. */
export function keepColumnSettings(columns: DataSettings, header: readonly string[]): DataSettings {
  const names = new Set(header);
  return {
    key: columns.key !== undefined && names.has(columns.key) ? columns.key : undefined,
    set: columns.set.filter(name => names.has(name)),
    types: columns.types.filter(entry => names.has(entry.name))
  };
}

/** A name for a new column at `index` that no other column has. */
function computeNewColumnName(header: readonly string[], index: number): string {
  const taken = new Set(header);
  let number = index + 1;
  let candidate = `${NAME_PREFIX}${number}`;
  while (taken.has(candidate)) {
    number += 1;
    candidate = `${NAME_PREFIX}${number}`;
  }
  return candidate;
}

/** Removes disappeared names without discarding unrelated invalid settings while the table is repaired. */
function dropRemovedColumnSettings(
  columns: DataSettings,
  before: readonly string[],
  after: readonly string[]
): DataSettings {
  const removed = new Set(before);
  for (const name of after) {
    removed.delete(name);
  }
  if (removed.size === 0) {
    return columns;
  }
  return {
    key: columns.key !== undefined && removed.has(columns.key) ? undefined : columns.key,
    set: columns.set.filter(name => !removed.has(name)),
    types: columns.types.filter(entry => !removed.has(entry.name))
  };
}

/** A duplicate has no unique occurrence whose rename can own its name-based settings. */
function computeHeaderRenames(
  before: readonly string[],
  after: readonly string[]
): ReadonlyMap<string, string> {
  const counts = new Map<string, number>();
  for (const name of before) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const renamed = new Map<string, string>();
  let index = 0;
  for (const name of before) {
    const next = after[index];
    index += 1;
    if (next === undefined || next === name) {
      continue;
    }
    if ((counts.get(name) ?? 0) > 1) {
      continue;
    }
    renamed.set(name, next);
  }
  return renamed;
}
