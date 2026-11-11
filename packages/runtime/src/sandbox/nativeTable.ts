import {computeTableData} from '#/sandbox/tables.ts';
import {createTableSelections, readTableSelection} from '#/sandbox/tableSelection.ts';
import type {TablePicks} from '#/sandbox/tableSelection.ts';
import type {NativeTable} from '#/sandbox/workerLane.ts';
import type {TableData, TableSelection} from '#/schemas/tables.ts';

/*
 * Types.
 */

export type NativeTableScope = {
  readonly prepare: (
    value: unknown
  ) => (mode?: TableSelection['mode'], key?: string) => readonly number[] | undefined;
  readonly read: () => NativeTable | undefined;
  readonly end: () => void;
};

/*
 * Helpers.
 */

/** Each body's callbacks expire together. No native rows are reconstructed from selected JS values. */
export function createNativeTableScope(picks?: TablePicks): NativeTableScope {
  const state: {isActive: boolean; table: NativeTable | undefined} = {isActive: true, table: undefined};
  return {
    prepare: (value: unknown) => {
      if (!state.isActive) {
        throw new Error('table must be called while its cell body is running.');
      }
      const {data, capturedRows: rows} = computeTableData(value);
      return (mode?: TableSelection['mode'], key?: string): readonly number[] | undefined => {
        if (!state.isActive) {
          throw new Error('table must be called while its cell body is running.');
        }
        if (mode === undefined) {
          state.table = {rows};
          return undefined;
        }
        const selection = readTableSelection({select: mode, key}, data);
        const positions = computeNativePositions(data, selection, picks);
        state.table = {rows, selection};
        return positions;
      };
    },
    read: (): NativeTable | undefined => state.table,
    end: () => {
      state.isActive = false;
      state.table = undefined;
    }
  };
}

function computeNativePositions(
  data: TableData,
  selection: TableSelection,
  picks: TablePicks | undefined
): readonly number[] {
  const selections = createTableSelections();
  const cellName = 'table';
  if (picks !== undefined) {
    if (picks.picked.kind === 'rows') {
      selections.set(cellName, picks.picked.rowIds, picks.revision);
    } else {
      selections.setMatch(cellName, picks.picked, picks.revision);
    }
  }
  const binding = selections.bindNative(cellName, data, selection);
  try {
    const picked = selections.readPicked(cellName);
    if (selection.mode === 'one') {
      let last: number | undefined;
      for (const position of picked ?? []) {
        last = position;
      }
      return last === undefined ? [] : [last];
    }
    return Array.from(picked ?? []).sort((first, second) => first - second);
  } finally {
    binding.dispose();
  }
}
