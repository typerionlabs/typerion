/*
 * The open notebook's cells as the editor shows them around their text. CodeMirror owns each cell's live
 * text, and the runtime owns its values, so neither is here: only what the cell's chrome draws.
 */

import {createAction, createEntityAdapter, createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';

import type {CellProblem} from '#/cellProblems.ts';

/*
 * Types.
 */

type CellEntry = {
  readonly name: string;
  readonly isEditedSinceRun: boolean;
  /** Why the last press of Run in this cell did nothing. */
  readonly runBlock: string | undefined;
  /** The newest check's problems, placed in the source it checked, or `undefined` before one landed. */
  readonly checked: CheckedCell | undefined;
};

/** A cell's problems in the source a check read. Plain arrays, as the store keeps its state. */
export type CheckedCell = {problems: CellProblem[]; source: string};

/** What a check says of the notebook as a whole. Its build, which holds JavaScript, stays out. */
export type CheckSummary =
  | {readonly kind: 'checked'; readonly errorCount: number; readonly notebookProblem: string | undefined}
  | {readonly kind: 'crashed'; readonly message: string};

/*
 * Constants.
 */

const cellsAdapter = createEntityAdapter<CellEntry, string>({selectId: cell => cell.name});

/** The view closed its notebook, so nothing of it shows when the next one opens. */
export const notebookClosed = createAction('notebook/closed');

/** A check landed: each cell's problems, and its word on the notebook. */
export const checkLanded = createAction<{
  readonly cells: Readonly<Record<string, CheckedCell>>;
  readonly summary: CheckSummary;
}>('check/landed');

export const cellsSlice = createSlice({
  name: 'cells',
  initialState: cellsAdapter.getInitialState(),
  reducers: {
    notebookOpened: (state, action: PayloadAction<readonly string[]>) => {
      cellsAdapter.setAll(
        state,
        action.payload.map(name => ({name, isEditedSinceRun: false, runBlock: undefined, checked: undefined}))
      );
    },
    /** Immer keeps the state as it was for a cell already marked, so a keystroke re-renders nothing. */
    cellEdited: (state, action: PayloadAction<string>) => {
      const cell = state.entities[action.payload];
      if (cell !== undefined) {
        cell.isEditedSinceRun = true;
      }
    },
    /**
     * A run started. Its payload names the cells edited while it waited for its check, whose marks stay,
     * since the run doesn't hold those edits.
     */
    runStarted: (state, action: PayloadAction<readonly string[]>) => {
      for (const cell of Object.values(state.entities)) {
        cell.isEditedSinceRun = action.payload.includes(cell.name);
        cell.runBlock = undefined;
      }
    },
    runBlocked: (state, action: PayloadAction<{readonly cellName: string; readonly reason: string}>) => {
      for (const cell of Object.values(state.entities)) {
        cell.runBlock = cell.name === action.payload.cellName ? action.payload.reason : undefined;
      }
    }
  },
  extraReducers: builder => {
    builder.addCase(notebookClosed, state => cellsAdapter.removeAll(state));
    builder.addCase(checkLanded, (state, action) => {
      for (const cell of Object.values(state.entities)) {
        const checked = action.payload.cells[cell.name];
        // A cell whose check says what the last one did keeps it, so it doesn't draw again.
        if (JSON.stringify(checked) !== JSON.stringify(cell.checked)) {
          cell.checked = checked;
        }
      }
    });
  },
  selectors: {
    selectCell: cellsAdapter.getSelectors().selectById
  }
});

export const {notebookOpened, cellEdited, runStarted, runBlocked} = cellsSlice.actions;

export const {selectCell} = cellsSlice.selectors;
