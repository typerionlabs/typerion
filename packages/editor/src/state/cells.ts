/*
 * The open notebook's cells as the editor shows them around their text. CodeMirror owns each cell's live
 * text, and the runtime owns its values, so neither is here: only what the cell's chrome draws.
 */

import {createEntityAdapter, createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';
import type {CellLanguage} from '@typerionlabs/format';

import type {CellProblem} from '#/cellProblems.ts';

/*
 * Types.
 */

type CellEntry = {
  readonly name: string;
  readonly language: CellLanguage;
  /** The source as opened, which the editor's stand-in shows until CodeMirror takes over. */
  readonly initialSource: string;
  readonly isEditedSinceRun: boolean;
  /** Why the last press of Run in this cell did nothing. */
  readonly runBlock: string | undefined;
  /** The newest check's problems, placed in the source it checked, or `undefined` before one landed. */
  readonly checked: CheckedCell | undefined;
};

/** A cell's problems in the source a check read. Plain arrays, as the store keeps its state. */
type CheckedCell = {problems: CellProblem[]; source: string};

/*
 * Constants.
 */

const cellsAdapter = createEntityAdapter<CellEntry, string>({selectId: cell => cell.name});

export const cellsSlice = createSlice({
  name: 'cells',
  initialState: cellsAdapter.getInitialState(),
  reducers: {
    notebookOpened: (
      state,
      action: PayloadAction<
        readonly {readonly name: string; readonly language: CellLanguage; readonly source: string}[]
      >
    ) => {
      cellsAdapter.setAll(
        state,
        action.payload.map(cell => ({
          name: cell.name,
          language: cell.language,
          initialSource: cell.source,
          isEditedSinceRun: false,
          runBlock: undefined,
          checked: undefined
        }))
      );
    },
    /** Immer keeps the state as it was for a cell already marked, so a keystroke re-renders nothing. */
    cellEdited: (state, action: PayloadAction<string>) => {
      const cell = state.entities[action.payload];
      if (cell !== undefined) {
        cell.isEditedSinceRun = true;
      }
    },
    /** `stillEdited` names the cells edited while the run waited for its check, which it doesn't hold. */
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
    },
    checkLanded: (state, action: PayloadAction<Readonly<Record<string, CheckedCell>>>) => {
      for (const cell of Object.values(state.entities)) {
        cell.checked = action.payload[cell.name];
      }
    }
  },
  selectors: {
    selectCell: cellsAdapter.getSelectors().selectById
  }
});

export const {notebookOpened, cellEdited, runStarted, runBlocked, checkLanded} = cellsSlice.actions;

export const {selectCell} = cellsSlice.selectors;
