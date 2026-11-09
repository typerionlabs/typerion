/*
 * Vim's keys for the data grid, apart from its DOM: each key, with what was typed before it, read as a
 * command. Fields are a line's characters and rows are its lines, so `h` and `l` move between fields,
 * `j` and `k` between rows, and `dd` deletes a row. The grid has no normal mode within a field's text.
 */

import {HEADER_ROW} from '#/dataGrid.ts';
import type {GridPosition} from '#/dataGrid.ts';

/*
 * Types.
 */

/** The grid's mode: moving, or selecting whole rows. Typing into a field is insert. */
export type GridVimMode = 'normal' | 'visual-line';

/** What has been typed toward a command: a count, and a first key such as the `d` of `dd`. */
export type GridVimPending = {readonly count: string; readonly prefix: 'g' | 'd' | 'y' | 'c' | undefined};

/** A move by fields or rows. `count` is `undefined` when none was typed. */
export type GridVimMove = 'left' | 'right' | 'up' | 'down' | 'row-start' | 'row-end';

export type GridVimCommand =
  | {readonly kind: 'move'; readonly move: GridVimMove; readonly count: number | undefined}
  /** A data row by its number from 1, as the grid shows it, or the first or last. */
  | {readonly kind: 'go-to-row'; readonly row: 'first' | 'last' | number}
  /** Insert mode in the field, with its text, its caret at the start or the end, or cleared. */
  | {readonly kind: 'edit'; readonly start: 'caret-start' | 'caret-end' | 'cleared'}
  | {readonly kind: 'clear'}
  | {readonly kind: 'open-row'; readonly side: 'below' | 'above'}
  /** `count` rows from the focus in normal mode, or the selected rows in visual line mode. */
  | {readonly kind: 'delete-rows'; readonly count: number}
  | {readonly kind: 'yank-rows'; readonly count: number}
  | {readonly kind: 'paste'; readonly side: 'below' | 'above'}
  | {readonly kind: 'visual-line'}
  | {readonly kind: 'undo'}
  | {readonly kind: 'redo'};

/**
 * What a key does: the command it completes, if any, and what stays pending. A key that isn't handled
 * keeps the grid's own meaning, as arrows, Tab, Enter, Space and Delete do.
 */
export type GridVimStep = {
  readonly isHandled: boolean;
  readonly pending: GridVimPending;
  readonly command: GridVimCommand | undefined;
};

/*
 * Constants.
 */

export const IDLE_PENDING: GridVimPending = {count: '', prefix: undefined};

/** The keys that complete a command in normal mode on their own. */
const SINGLE_KEYS: Readonly<Record<string, GridVimCommand>> = {
  h: {kind: 'move', move: 'left', count: undefined},
  j: {kind: 'move', move: 'down', count: undefined},
  k: {kind: 'move', move: 'up', count: undefined},
  l: {kind: 'move', move: 'right', count: undefined},
  $: {kind: 'move', move: 'row-end', count: undefined},
  i: {kind: 'edit', start: 'caret-start'},
  a: {kind: 'edit', start: 'caret-end'},
  s: {kind: 'edit', start: 'cleared'},
  x: {kind: 'clear'},
  o: {kind: 'open-row', side: 'below'},
  O: {kind: 'open-row', side: 'above'},
  p: {kind: 'paste', side: 'below'},
  P: {kind: 'paste', side: 'above'},
  V: {kind: 'visual-line'},
  u: {kind: 'undo'}
};

/** The keys that start a two-key command, and the second key that completes it. */
const PREFIXES: Readonly<Record<string, NonNullable<GridVimPending['prefix']>>> = {
  g: 'g',
  d: 'd',
  y: 'y',
  c: 'c'
};

/** The operators completed by a repeated key in normal mode. */
const NORMAL_OPERATORS = {
  d: {kind: 'delete-rows', count: 1},
  y: {kind: 'yank-rows', count: 1},
  c: {kind: 'edit', start: 'cleared'}
} as const;

/** Visual operators act on the selection. Only row moves take a count. */
const VISUAL_KEYS: Readonly<Record<string, GridVimCommand>> = {
  j: {kind: 'move', move: 'down', count: undefined},
  k: {kind: 'move', move: 'up', count: undefined},
  d: {kind: 'delete-rows', count: 1},
  x: {kind: 'delete-rows', count: 1},
  y: {kind: 'yank-rows', count: 1},
  V: {kind: 'visual-line'}
};

/*
 * Helpers.
 */

/** Unbound printable Vim keys stay commands rather than accidentally starting an edit. */
export function readGridVimKey(
  pending: GridVimPending,
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey'>,
  mode: GridVimMode
): GridVimStep {
  const {key, ctrlKey} = event;
  if (ctrlKey) {
    return key === 'r' ? complete({kind: 'redo'}) : skip();
  }
  // Space toggles a checkbox, as it does without Vim.
  if (key.length !== 1 || key === ' ') {
    return skip();
  }
  return readPrintableKey(pending, key, mode);
}

/**
 * Where a move of `count` fields or rows lands, kept inside the grid. The header is the row above the
 * first, so `k` reaches a column's name.
 */
export function computeVimMove(
  position: GridPosition,
  move: GridVimMove,
  count: number,
  rowCount: number,
  columnCount: number
): GridPosition {
  const clampRow = (row: number) => Math.min(Math.max(row, HEADER_ROW), Math.max(rowCount - 1, HEADER_ROW));
  const clampColumn = (column: number) => Math.min(Math.max(column, 0), Math.max(columnCount - 1, 0));
  const {row, column} = position;
  switch (move) {
    case 'up':
      return {row: clampRow(row - count), column};
    case 'down':
      return {row: clampRow(row + count), column};
    case 'left':
      return {row, column: clampColumn(column - count)};
    case 'right':
      return {row, column: clampColumn(column + count)};
    case 'row-start':
      return {row, column: 0};
    case 'row-end':
      return {row, column: clampColumn(columnCount - 1)};
  }
}

/** The data row `go-to-row` lands on. A table with no rows has only its header to go to. */
export function computeVimRow(row: 'first' | 'last' | number, rowCount: number): number {
  if (rowCount === 0) {
    return HEADER_ROW;
  }
  if (row === 'first') {
    return 0;
  }
  if (row === 'last') {
    return rowCount - 1;
  }
  return Math.min(Math.max(row - 1, 0), rowCount - 1);
}

/** Prefixes consume the next key before digits can extend a count. */
function readPrintableKey(pending: GridVimPending, key: string, mode: GridVimMode): GridVimStep {
  const count = pending.count === '' ? undefined : Number(pending.count);
  if (pending.prefix !== undefined) {
    return completePrefix(pending.prefix, key, count, mode);
  }
  if (/^[1-9]$/.test(key) || (key === '0' && pending.count !== '')) {
    return {isHandled: true, pending: {count: pending.count + key, prefix: undefined}, command: undefined};
  }
  return mode === 'visual-line' ? readVisualKey(key, count) : readNormalKey(pending, key, count);
}

function readNormalKey(pending: GridVimPending, key: string, count: number | undefined): GridVimStep {
  if (key === '0') {
    return complete({kind: 'move', move: 'row-start', count: undefined});
  }
  if (key === 'G') {
    return complete({kind: 'go-to-row', row: count ?? 'last'});
  }
  const prefix = PREFIXES[key];
  if (prefix !== undefined) {
    return {isHandled: true, pending: {count: pending.count, prefix}, command: undefined};
  }
  const command = SINGLE_KEYS[key];
  return complete(command?.kind === 'move' ? {...command, count} : command);
}

/** The second key of `gg`, `dd`, `yy` or `cc`. Any other key drops what was pending. */
function completePrefix(
  prefix: NonNullable<GridVimPending['prefix']>,
  key: string,
  count: number | undefined,
  mode: GridVimMode
): GridVimStep {
  if (key !== prefix) {
    return complete(undefined);
  }
  if (prefix === 'g') {
    return complete({kind: 'go-to-row', row: count ?? 'first'});
  }
  if (mode !== 'normal') {
    return complete(undefined);
  }
  const command = NORMAL_OPERATORS[prefix];
  if (command.kind === 'edit') {
    return complete(command);
  }
  return complete({...command, count: count ?? 1});
}

/** A key in visual line mode, where `d`, `x` and `y` act on the selected rows at once. */
function readVisualKey(key: string, count: number | undefined): GridVimStep {
  if (key === 'g') {
    return {
      isHandled: true,
      pending: {count: count === undefined ? '' : String(count), prefix: 'g'},
      command: undefined
    };
  }
  if (key === 'G') {
    return complete({kind: 'go-to-row', row: count ?? 'last'});
  }
  const command = VISUAL_KEYS[key];
  return complete(command?.kind === 'move' ? {...command, count} : command);
}

function complete(command: GridVimCommand | undefined): GridVimStep {
  return {isHandled: true, pending: IDLE_PENDING, command};
}

function skip(): GridVimStep {
  return {isHandled: false, pending: IDLE_PENDING, command: undefined};
}
