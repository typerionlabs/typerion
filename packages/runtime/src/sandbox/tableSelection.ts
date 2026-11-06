/*
 * The rows a reader picks from a cell's table, which `table(rows, {select})` hands its cell as a signal.
 * The page holds what the reader picked, by row identity, and sends it with `set-table-selection`. The
 * runtime keeps the latest per cell, apart from any one run, so a cell that runs again with new rows
 * keeps every pick its new rows still hold. A pick its rows no longer hold is dropped, never moved to
 * another row, and the page hears which picks remain.
 */

import {computeKeyIndex, computeRowId} from '#/lib/tableRowIds.ts';
import {signal} from '#/sandbox/signals.ts';
import type {Signal, StateSignal} from '#/sandbox/signals.ts';
import type {TableRow} from '#/sandbox/tables.ts';
import {SELECT_MODES} from '#/schemas/tables.ts';
import type {TableData, TableSelection} from '#/schemas/tables.ts';

/*
 * Types.
 */

/** What one run's `table` call is bound to: the signal it returns, and its end. */
export type TableSelectBinding = {
  readonly value: Signal<unknown>;
  readonly dispose: () => void;
};

/** What the reader last picked from a cell's table, and which of their changes that was. */
type Picks = {readonly rowIds: readonly string[]; readonly revision: number};

/** A run's rows by identity, and how to turn picks into the value its cell reads. */
type RunRows = {
  readonly indexById: ReadonlyMap<string, number>;
  readonly rows: readonly TableRow[];
  readonly mode: TableSelection['mode'];
};

export type TableSelections = {
  /** Binds a run's `table` call to its cell's picks, or throws, in the author's terms, for a bad key. */
  readonly bind: (
    cellName: string,
    data: TableData,
    rows: readonly TableRow[],
    selection: TableSelection
  ) => TableSelectBinding;
  /** The reader's latest picks for a cell's table, applied to the run that shows it now. */
  readonly set: (cellName: string, rowIds: readonly string[], revision: number) => void;
  /** Forgets every cell the notebook no longer has, picks a reader made before it ran included. */
  readonly keepOnly: (cellNames: ReadonlySet<string>) => void;
};

/*
 * Constants.
 */

const NO_PICKS: Picks = {rowIds: [], revision: 0};

/**
 * Every cell's table selection. `onDropped` hears when picks were dropped, with the picks that remain.
 */
export function createTableSelections(
  onDropped: (cellName: string, rowIds: readonly string[], droppedCount: number, revision: number) => void
): TableSelections {
  const picksByCell = new Map<string, Picks>();
  // Each cell's live run, whose signal the reader's next picks set.
  const boundByCell = new Map<string, {readonly runRows: RunRows; readonly value: StateSignal<unknown>}>();
  /** The picks the run's rows hold, kept, and the page told when any were dropped. */
  const keepPicks = (cellName: string, runRows: RunRows, picks: Picks): readonly string[] => {
    const {kept, droppedCount} = keepRowIds(picks.rowIds, runRows);
    if (droppedCount > 0) {
      picksByCell.set(cellName, {rowIds: kept, revision: picks.revision});
      onDropped(cellName, kept, droppedCount, picks.revision);
    }
    return kept;
  };

  return {
    bind: (cellName, data, rows, selection) => {
      const ids = computeUniqueRowIds(data, selection.key);
      const runRows: RunRows = {
        indexById: new Map(ids.map((id, index) => [id, index])),
        rows,
        mode: selection.mode
      };
      const kept = keepPicks(cellName, runRows, picksByCell.get(cellName) ?? NO_PICKS);
      const value = signal(computeSelectedValue(kept, runRows), {equals: checkIsSameValue});
      const bound = {runRows, value};
      boundByCell.set(cellName, bound);
      return {
        value,
        dispose: () => {
          if (boundByCell.get(cellName) === bound) {
            boundByCell.delete(cellName);
          }
        }
      };
    },
    set: (cellName, rowIds, revision) => {
      const picks = {rowIds, revision};
      picksByCell.set(cellName, picks);
      const bound = boundByCell.get(cellName);
      if (bound === undefined) {
        return;
      }
      bound.value.set(computeSelectedValue(keepPicks(cellName, bound.runRows, picks), bound.runRows));
    },
    keepOnly: cellNames => {
      for (const cellName of new Set([...picksByCell.keys(), ...boundByCell.keys()])) {
        if (!cellNames.has(cellName)) {
          picksByCell.delete(cellName);
          boundByCell.delete(cellName);
        }
      }
    }
  };
}

/*
 * Helpers.
 */

/** The options as a selection, or an error that names what's wrong in the author's terms. */
export function readTableSelection(options: unknown, data: TableData): TableSelection {
  if (typeof options !== 'object' || options === null) {
    throw new TypeError("table's options are an object, such as {select: 'many'}.");
  }
  const {select, key} = options as {readonly select?: unknown; readonly key?: unknown};
  if (!(SELECT_MODES as readonly unknown[]).includes(select)) {
    throw new TypeError(`select takes 'one' or 'many', not ${formatGiven(select)}.`);
  }
  const mode = select as TableSelection['mode'];
  return key === undefined ? {mode} : {mode, key: checkSelectKey(key, data)};
}

/** @throws When the key isn't a column's name. */
function checkSelectKey(key: unknown, data: TableData): string {
  if (typeof key !== 'string') {
    throw new TypeError(`key names a column, as a string, not ${formatGiven(key)}.`);
  }
  // A table with no rows has no columns to check a key against, and nothing to pick.
  if (data.rows.length > 0 && computeKeyIndex(data.columns, key) === undefined) {
    const names = data.columns.map(column => column.name).join(', ');
    throw new TypeError(`key "${key}" is not a column of this table. Its columns are ${names}.`);
  }
  return key;
}

/**
 * Each row's identity. A key names one row, so a key that repeats or is missing is an error, where a
 * row picked by it would be ambiguous.
 */
function computeUniqueRowIds(data: TableData, key: string | undefined): readonly string[] {
  const keyIndex = computeKeyIndex(data.columns, key);
  const ids = data.rows.map(row => computeRowId(row, keyIndex));
  if (keyIndex === undefined) {
    return ids;
  }
  const firstRowById = new Map<string, number>();
  for (const [index, row] of data.rows.entries()) {
    if (row[keyIndex] === undefined) {
      throw new TypeError(`Row ${index + 1} has no ${key}. A key names every row, so each needs one.`);
    }
    const id = ids[index] ?? '';
    const first = firstRowById.get(id);
    if (first !== undefined) {
      throw new TypeError(
        `Rows ${first + 1} and ${index + 1} have the same ${key}, "${id}". A key names one row, so each row needs its own.`
      );
    }
    firstRowById.set(id, index);
  }
  return ids;
}

/** The picks the run's rows hold, in the order they came, and how many they don't. */
function keepRowIds(
  rowIds: readonly string[],
  runRows: RunRows
): {readonly kept: readonly string[]; readonly droppedCount: number} {
  const held = [...new Set(rowIds)].filter(id => runRows.indexById.has(id));
  // A table of one pick keeps the latest, should several arrive.
  const kept = runRows.mode === 'one' ? held.slice(-1) : held;
  return {kept, droppedCount: new Set(rowIds).size - kept.length};
}

/** The picked rows in the table's own order, or for a table of one pick, its row or `undefined`. */
function computeSelectedValue(rowIds: readonly string[], runRows: RunRows): unknown {
  const indices = rowIds.flatMap(id => {
    const index = runRows.indexById.get(id);
    return index === undefined ? [] : [index];
  });
  const rows = indices.toSorted((a, b) => a - b).flatMap(index => runRows.rows[index] ?? []);
  return runRows.mode === 'one' ? rows[0] : rows;
}

/** The same rows, so a reader's repeat of the same picks notifies no reader of the signal. */
function checkIsSameValue(first: unknown, second: unknown): boolean {
  if (!Array.isArray(first) || !Array.isArray(second)) {
    return Object.is(first, second);
  }
  return first.length === second.length && first.every((row, index) => Object.is(row, second[index]));
}

function formatGiven(value: unknown): string {
  return typeof value === 'string' ? `'${value}'` : String(value);
}
