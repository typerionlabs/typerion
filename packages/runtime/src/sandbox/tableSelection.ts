/*
 * The rows a reader picks from a cell's table, which `table(rows, {select})` hands its cell as a signal.
 * The page sends rows by identity with `set-table-selection`, or a filter match with optional
 * inclusions and exclusions with `set-table-match`, so picking every row of a large table names none
 * of them. The runtime keeps the latest per cell, apart from any one run. A rerun keeps explicitly
 * picked rows it still holds and applies a match to new rows. Missing explicit identities are dropped,
 * never moved to another row, and the page hears which picks remain without expanding a match.
 */

import type {ResultColumn} from '@typerionlabs/format';

import {listMatchingRows} from '#/lib/tableQuery.ts';
import {computeKeyIndex, computeRowId} from '#/lib/tableRowIds.ts';
import {signal} from '#/sandbox/signals.ts';
import type {Signal, StateSignal} from '#/sandbox/signals.ts';
import {attachTableColumns, describeTableColumns} from '#/sandbox/tableColumns.ts';
import type {TableRow} from '#/sandbox/tables.ts';
import {SELECT_MODES} from '#/schemas/tables.ts';
import type {TableData, TableMatch, TableSelection} from '#/schemas/tables.ts';

/*
 * Types.
 */

/** What one run's `table` call is bound to: the signal it returns, and its end. */
export type TableSelectBinding = {
  readonly value: Signal<unknown>;
  readonly dispose: () => void;
};

/** What the reader last picked from a cell's table, and which of their changes that was. */
type Picks = {
  readonly picked:
    | {readonly kind: 'rows'; readonly rowIds: readonly string[]}
    | (TableMatch & {readonly kind: 'match'});
  readonly revision: number;
};

/** A run's rows by identity, and how to turn picks into the value its cell reads. */
type RunRows = {
  readonly data: TableData;
  readonly ids: readonly string[];
  readonly indexById: ReadonlyMap<string, number>;
  readonly rows: readonly TableRow[];
  readonly columns: readonly ResultColumn[] | undefined;
  readonly mode: TableSelection['mode'];
};

type BoundRun = {
  readonly runRows: RunRows;
  readonly value: StateSignal<unknown>;
  picked: ReadonlySet<number>;
};

/** The picks retained after a table loses rows or can no longer resolve its match. */
export type DroppedPicks = {
  readonly name: string;
  readonly droppedCount: number;
  readonly revision: number;
} & (
  | {readonly kind: 'rows'; readonly rowIds: readonly string[]}
  | {readonly kind: 'match'; readonly match: TableMatch}
);

export type TableSelections = {
  /** Binds a run's `table` call to its cell's picks, or throws, in the author's terms, for a bad key. */
  readonly bind: (
    cellName: string,
    data: TableData,
    rows: readonly TableRow[],
    selection: TableSelection
  ) => TableSelectBinding;
  /** The reader's latest picks for a cell's table by identity, applied to the run that shows it now. */
  readonly set: (cellName: string, rowIds: readonly string[], revision: number) => void;
  /**
   * The reader's latest match and explicit inclusions, minus exclusions. Missing inclusions are
   * pruned on rerun without replacing the match. A match a table can't resolve, one of one pick or
   * one whose filter names a column it lacks, drops to no picks. The page hears either change.
   */
  readonly setMatch: (cellName: string, match: TableMatch, revision: number) => void;
  /** The positions of the rows picked from a cell's table now, or `undefined` for one that selects none. */
  readonly readPicked: (cellName: string) => ReadonlySet<number> | undefined;
  /** Forgets every cell the notebook no longer has, picks a reader made before it ran included. */
  readonly keepOnly: (cellNames: ReadonlySet<string>) => void;
  /** Permanently forgets named cells' picks, current bindings, and last resolved counts. */
  readonly dropCells: (cellNames: readonly string[]) => void;
};

/*
 * Constants.
 */

const NO_PICKS: Picks = {picked: {kind: 'rows', rowIds: []}, revision: 0};

/**
 * Every cell's table selection. `onDropped` hears which picks remain without expanding a match.
 */
export function createTableSelections(onDropped: (change: DroppedPicks) => void): TableSelections {
  const picksByCell = new Map<string, Picks>();
  // Each cell's live run, whose signal the reader's next picks set.
  const boundByCell = new Map<string, BoundRun>();
  // How many rows each cell's picks named when last resolved, which a dropped match reports.
  const pickedCountByCell = new Map<string, number>();
  /**
   * The positions of the rows the picks name in the run's rows. Explicit identities the run doesn't
   * hold are pruned, and the page hears without expanding matched rows into identities.
   */
  const resolvePicks = (cellName: string, runRows: RunRows, picks: Picks): ReadonlySet<number> => {
    const {picked} = picks;
    if (picked.kind === 'match') {
      const matched = runRows.mode === 'many' ? resolveMatch(picked, runRows) : undefined;
      if (matched === undefined) {
        // Invalid matches pick none rather than taking rows the reader never meant.
        picksByCell.set(cellName, {picked: {kind: 'rows', rowIds: []}, revision: picks.revision});
        onDropped({
          kind: 'rows',
          name: cellName,
          rowIds: [],
          droppedCount: Math.max(1, pickedCountByCell.get(cellName) ?? 0),
          revision: picks.revision
        });
        return new Set();
      }
      if (picked.includeRowIds === undefined) {
        return matched;
      }
      const {kept, droppedCount} = keepRowIds(picked.includeRowIds, runRows);
      if (droppedCount === 0) {
        return matched;
      }
      const match: TableMatch = {
        search: picked.search,
        filters: picked.filters,
        exceptRowIds: picked.exceptRowIds,
        includeRowIds: kept
      };
      picksByCell.set(cellName, {picked: {...match, kind: 'match'}, revision: picks.revision});
      onDropped({kind: 'match', name: cellName, match, droppedCount, revision: picks.revision});
      return matched;
    }
    const {kept, droppedCount} = keepRowIds(picked.rowIds, runRows);
    if (droppedCount > 0) {
      picksByCell.set(cellName, {picked: {kind: 'rows', rowIds: kept}, revision: picks.revision});
      onDropped({kind: 'rows', name: cellName, rowIds: kept, droppedCount, revision: picks.revision});
    }
    return new Set(kept.flatMap(id => runRows.indexById.get(id) ?? []));
  };
  const apply = (cellName: string, picks: Picks): void => {
    const previous = picksByCell.get(cellName);
    if (previous !== undefined && picks.revision <= previous.revision) {
      return;
    }
    picksByCell.set(cellName, picks);
    const bound = boundByCell.get(cellName);
    if (bound === undefined) {
      return;
    }
    bound.picked = resolvePicks(cellName, bound.runRows, picks);
    pickedCountByCell.set(cellName, bound.picked.size);
    bound.value.set(computeSelectedValue(bound.picked, bound.runRows));
  };
  const dropCells = (cellNames: readonly string[]): void => {
    for (const cellName of cellNames) {
      picksByCell.delete(cellName);
      boundByCell.delete(cellName);
      pickedCountByCell.delete(cellName);
    }
  };

  return {
    bind: (cellName, data, rows, selection) => {
      const ids = computeUniqueRowIds(data, selection.key);
      const runRows: RunRows = {
        data,
        ids,
        indexById: new Map(ids.map((id, index) => [id, index])),
        rows,
        columns: describeTableColumns(rows),
        mode: selection.mode
      };
      const picked = resolvePicks(cellName, runRows, picksByCell.get(cellName) ?? NO_PICKS);
      pickedCountByCell.set(cellName, picked.size);
      const value = signal(computeSelectedValue(picked, runRows), {equals: checkIsSameValue});
      const bound: BoundRun = {runRows, value, picked};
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
    set: (cellName, rowIds, revision) => apply(cellName, {picked: {kind: 'rows', rowIds}, revision}),
    setMatch: (cellName, match, revision) => apply(cellName, {picked: {...match, kind: 'match'}, revision}),
    readPicked: cellName => boundByCell.get(cellName)?.picked,
    keepOnly: cellNames => {
      const known = new Set([...picksByCell.keys(), ...boundByCell.keys(), ...pickedCountByCell.keys()]);
      dropCells([...known].filter(cellName => !cellNames.has(cellName)));
    },
    dropCells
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
  if (data.rowCount > 0 && computeKeyIndex(data.columns, key) === undefined) {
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
  const ids = Array.from({length: data.rowCount}, (_, row) =>
    computeRowId(readIdentityRow(data, row, keyIndex), keyIndex)
  );
  if (keyIndex === undefined) {
    return ids;
  }
  const firstRowById = new Map<string, number>();
  for (let index = 0; index < data.rowCount; index += 1) {
    if (data.readCell(index, keyIndex) === undefined) {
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

function readIdentityRow(
  data: TableData,
  row: number,
  keyIndex: number | undefined
): readonly (string | undefined)[] {
  return data.columns.map((_, column) =>
    keyIndex === undefined || column === keyIndex ? data.readCell(row, column) : undefined
  );
}

/** The picks the run's rows hold, in the order they came, and how many they don't. */
function keepRowIds(
  rowIds: readonly string[],
  runRows: RunRows
): {readonly kept: string[]; readonly droppedCount: number} {
  const held = [...new Set(rowIds)].filter(id => runRows.indexById.has(id));
  // A table of one pick keeps the latest, should several arrive.
  const kept = runRows.mode === 'one' ? held.slice(-1) : held;
  return {kept, droppedCount: new Set(rowIds).size - kept.length};
}

/** Matched and explicitly included rows, minus exclusions, or `undefined` for an invalid filter. */
function resolveMatch(match: TableMatch, runRows: RunRows): ReadonlySet<number> | undefined {
  if (runRows.rows.length === 0) {
    return new Set();
  }
  const matching = listMatchingRows(runRows.data, match);
  if (matching === undefined) {
    return undefined;
  }
  const excepted = new Set(match.exceptRowIds);
  const picked = new Set(matching);
  for (const rowId of match.includeRowIds ?? []) {
    const index = runRows.indexById.get(rowId);
    if (index !== undefined) {
      picked.add(index);
    }
  }
  return new Set([...picked].filter(index => !excepted.has(runRows.ids[index] ?? '')));
}

/** The picked rows in the table's own order, or for a table of one pick, its row or `undefined`. */
function computeSelectedValue(picked: ReadonlySet<number>, runRows: RunRows): unknown {
  const rows = [...picked].toSorted((a, b) => a - b).flatMap(index => runRows.rows[index] ?? []);
  if (runRows.mode === 'one') {
    return rows[0];
  }
  return runRows.columns === undefined ? rows : attachTableColumns(rows, runRows.columns);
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
