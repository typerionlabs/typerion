/*
 * The open notebook's cells as the editor shows them around their text. CodeMirror owns each cell's live
 * text, and the runtime owns its values, so neither is here: only what the cell's chrome draws.
 */

import {createAction, createEntityAdapter, createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';

import type {CellProblem} from '#/cellProblems.ts';
import {createEntityState} from '#/state/entityState.ts';
import {cellAdded, cellRemoved, cellRenamed} from '#/state/notebook.ts';

/*
 * Types.
 */

export type CellEntry = {
  readonly name: string;
  readonly isEditedSinceRun: boolean;
  /** Why the last press of Run in this cell did nothing. */
  readonly runBlock: string | undefined;
  /** The newest check's problems, placed in the source it checked, or `undefined` before one landed. */
  readonly checked: CheckedCell | undefined;
  /** The value names the newest check that built found this cell exporting. */
  readonly valueExports: string[] | undefined;
  /**
   * The source a newer saved version put in this cell, or `undefined` when none has. A check of exactly
   * this source isn't the person's edit, so nothing they didn't do starts a download on its account.
   */
  readonly installedSource: string | undefined;
  /** Who changed the cell in a version saved elsewhere, for a short while after it was installed. */
  readonly changeMark: ChangeMark | undefined;
};

/**
 * One install's credit to whoever saved it. `name` is the name it gave, if any. `id` tells installs apart,
 * so an older install's expiry leaves a newer mark on the same cell.
 */
export type ChangeMark = {readonly name: string | undefined; readonly id: number};

/** A cell's problems in the source a check read. Plain arrays, as the store keeps its state. */
export type CheckedCell = {problems: CellProblem[]; source: string};

/** What a check says of the notebook as a whole. Its build, which holds JavaScript, stays out. */
export type CheckSummary =
  | {
      readonly kind: 'checked';
      readonly errorCount: number;
      readonly notebookProblem: string | undefined;
      readonly checkMs: number | undefined;
    }
  | {readonly kind: 'crashed'; readonly message: string}
  | {readonly kind: 'unanswered'; readonly message: string};

/*
 * Constants.
 */

const cellsAdapter = createEntityAdapter<CellEntry, string>({selectId: cell => cell.name});

const FRESH_ENTRY = {
  isEditedSinceRun: false,
  runBlock: undefined,
  checked: undefined,
  valueExports: undefined,
  installedSource: undefined,
  changeMark: undefined
} as const;

const initialState = {
  ...createEntityState<CellEntry>(),
  runNotice: undefined as string | undefined
};

/** The view closed its notebook, so nothing of it shows when the next one opens. */
export const notebookClosed = createAction('notebook/closed');

/**
 * A check landed: each cell's problems, its word on the notebook, and each cell's exported values, or
 * `undefined` when it built nothing, which keeps the last ones known.
 */
export const checkLanded = createAction<{
  readonly cells: Readonly<Record<string, CheckedCell>>;
  readonly summary: CheckSummary;
  readonly valueExports: Readonly<Record<string, string[]>> | undefined;
}>('check/landed');

/*
 * Slice.
 */

export const cellsSlice = createSlice({
  name: 'cells',
  initialState,
  reducers: {
    notebookOpened: (state, action: PayloadAction<readonly string[]>) => {
      const entries = cellsAdapter.addMany(
        createEntityState<CellEntry>(),
        action.payload.map(name => ({name, ...FRESH_ENTRY}))
      );
      return {...state, ...entries};
    },
    /** Repeated keystrokes keep state unchanged once stale fixes are gone and the cell is marked edited. */
    cellEdited: (state, action: PayloadAction<string>) => {
      const cell = state.entities[action.payload];
      if (cell !== undefined) {
        cell.isEditedSinceRun = true;
        for (const problem of cell.checked?.problems ?? []) {
          delete problem.fixes;
        }
      }
    },
    /** A rename rewrote these cells' references to it, which leaves what each ran with unchanged. */
    renameRewritten: (state, action: PayloadAction<readonly string[]>) => {
      for (const name of action.payload) {
        const cell = state.entities[name];
        if (cell !== undefined) {
          cell.isEditedSinceRun = false;
        }
      }
    },
    /** A newer saved version put `source` in the cell, which marks it edited since its run as typing does. */
    cellSourceInstalled: (state, action: PayloadAction<{readonly name: string; readonly source: string}>) => {
      const cell = state.entities[action.payload.name];
      if (cell !== undefined) {
        cell.installedSource = action.payload.source;
        cell.isEditedSinceRun = true;
      }
    },
    /** A newer saved version changed `names`, which say who saved it, over any mark they held. */
    cellsMarked: (
      state,
      action: PayloadAction<{readonly names: readonly string[]; readonly mark: ChangeMark}>
    ) => {
      for (const name of action.payload.names) {
        const cell = state.entities[name];
        if (cell !== undefined) {
          cell.changeMark = action.payload.mark;
        }
      }
    },
    /** Mark `id` has shown long enough. Only the cells it still marks lose it. */
    changeMarkExpired: (state, action: PayloadAction<number>) => {
      for (const cell of Object.values(state.entities)) {
        if (cell.changeMark?.id === action.payload) {
          cell.changeMark = undefined;
        }
      }
    },
    /**
     * Accepted execution clears only covered edits. A quiet subset preserves reports it cannot satisfy.
     */
    runStarted: (
      state,
      action: PayloadAction<{
        readonly edited: readonly string[];
        readonly executed: readonly string[];
        readonly report: 'reset' | 'preserve-unexecuted';
      }>
    ) => {
      if (action.payload.report === 'reset') {
        state.runNotice = undefined;
      }
      for (const cell of Object.values(state.entities)) {
        cell.isEditedSinceRun = action.payload.edited.includes(cell.name);
        if (action.payload.report === 'reset' || action.payload.executed.includes(cell.name)) {
          cell.runBlock = undefined;
        }
      }
    },
    /** A run that did nothing, from a cell's Run, or with no `cellName`, from Run all. */
    runBlocked: (
      state,
      action: PayloadAction<{readonly cellName: string | undefined; readonly reason: string}>
    ) => {
      state.runNotice = action.payload.cellName === undefined ? action.payload.reason : undefined;
      for (const cell of Object.values(state.entities)) {
        cell.runBlock = cell.name === action.payload.cellName ? action.payload.reason : undefined;
      }
    }
  },
  extraReducers: builder => {
    builder.addCase(notebookClosed, () => initialState);
    builder.addCase(cellAdded, (state, action) => {
      cellsAdapter.addOne(state, {name: action.payload.cell.name, ...FRESH_ENTRY});
    });
    builder.addCase(cellRemoved, (state, action) => cellsAdapter.removeOne(state, action.payload.name));
    builder.addCase(cellRenamed, (state, action) => {
      const entry = state.entities[action.payload.from];
      if (entry !== undefined) {
        cellsAdapter.removeOne(state, action.payload.from);
        cellsAdapter.addOne(state, {...entry, name: action.payload.to});
      }
    });
    builder.addCase(checkLanded, (state, action) => {
      for (const cell of Object.values(state.entities)) {
        const checked = readOwnEntry(action.payload.cells, cell.name);
        const valueExports = readOwnEntry(action.payload.valueExports, cell.name) ?? cell.valueExports;
        // A cell whose check says what the last one did keeps each part, so it doesn't draw again. One
        // update holds both, since an update replaces the entry the loop holds.
        const isCheckedNew = JSON.stringify(checked) !== JSON.stringify(cell.checked);
        const isExportsNew = JSON.stringify(valueExports) !== JSON.stringify(cell.valueExports);
        if (isCheckedNew || isExportsNew) {
          const changes = {
            checked: isCheckedNew ? checked : cell.checked,
            valueExports: isExportsNew ? valueExports : cell.valueExports
          };
          cellsAdapter.updateOne(state, {id: cell.name, changes});
        }
      }
    });
  },
  selectors: {
    selectCell: cellsAdapter.getSelectors().selectById,
    selectRunNotice: state => state.runNotice
  }
});

export const {
  notebookOpened,
  cellEdited,
  renameRewritten,
  cellSourceInstalled,
  cellsMarked,
  changeMarkExpired,
  runStarted,
  runBlocked
} = cellsSlice.actions;

/*
 * Selectors.
 */

export const {selectCell, selectRunNotice} = cellsSlice.selectors;

/*
 * Helpers.
 */

/** A cell's own entry, never one a cell named like `constructor` inherits from `Object`. */
function readOwnEntry<T>(entries: Readonly<Record<string, T>> | undefined, cellName: string): T | undefined {
  return entries !== undefined && Object.hasOwn(entries, cellName) ? entries[cellName] : undefined;
}
