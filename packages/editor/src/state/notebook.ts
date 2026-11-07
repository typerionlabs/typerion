/*
 * The open notebook's shape as its author edits it: its title and description, and its cells in order
 * with each one's name and kind. CodeMirror owns each code cell's live text, so a row's source is the
 * text as the notebook opened, or as a cell was added or a rename rewrote it.
 */

import {createEntityAdapter, createSlice} from '@reduxjs/toolkit';
import type {EntityState, PayloadAction} from '@reduxjs/toolkit';
import type {Cell, Notebook} from '@typerionlabs/format';

import {readDefaultNameNumber} from '#/cellNames.ts';

/*
 * Types.
 */

/** A cell and the id it keeps through a rename, which the page draws it by. */
export type CellRow = {readonly id: string; readonly cell: Cell};

/** The open notebook's shape, as the store holds it. */
export type NotebookShape = {
  /** The notebook this shape is of, or `undefined` before one opened. */
  readonly notebookId: string | undefined;
  readonly title: string;
  readonly summary: string;
  readonly preview: string | undefined;
  readonly rows: EntityState<CellRow, string>;
  /** The highest default-name number opened or issued on this page, as exact decimal text. */
  readonly highestIssued: string;
  /** The next new row's id. */
  readonly nextRow: number;
};

export type CellStep = -1 | 1;

/*
 * Constants.
 */

const rowsAdapter = createEntityAdapter<CellRow, string>({selectId: row => row.id});

const rowSelectors = rowsAdapter.getSelectors();

const initialState: NotebookShape = {
  notebookId: undefined,
  title: '',
  summary: '',
  preview: undefined,
  rows: rowsAdapter.getInitialState(),
  highestIssued: '0',
  nextRow: 0
};

export const notebookSlice = createSlice({
  name: 'notebook',
  initialState,
  reducers: {
    /** A notebook opened. Each cell's id is its name as opened, which a later rename leaves alone. */
    notebookLaidOut: (_state, action: PayloadAction<{readonly id: string; readonly notebook: Notebook}>) => {
      const {id, notebook} = action.payload;
      return {
        ...initialState,
        notebookId: id,
        title: notebook.title,
        summary: notebook.summary,
        preview: notebook.preview,
        highestIssued: notebook.cells.reduce(
          (highest, cell) => computeHighestIssued(highest, cell.name),
          '0'
        ),
        rows: rowsAdapter.setAll(
          rowsAdapter.getInitialState(),
          notebook.cells.map(cell => ({id: cell.name, cell}))
        )
      };
    },
    titleChanged: (state, action: PayloadAction<string>) => {
      state.title = action.payload;
    },
    summaryChanged: (state, action: PayloadAction<string>) => {
      state.summary = action.payload;
    },
    /** A new cell after the row `afterId`, or first with none. */
    cellAdded: (
      state,
      action: PayloadAction<{readonly afterId: string | undefined; readonly cell: Cell}>
    ) => {
      const {afterId, cell} = action.payload;
      // Opened names can already occupy generated row IDs.
      while (state.rows.entities[`new-${state.nextRow}`] !== undefined) {
        state.nextRow += 1;
      }
      const id = `new-${state.nextRow}`;
      state.nextRow += 1;
      state.highestIssued = computeHighestIssued(state.highestIssued, cell.name);
      rowsAdapter.addOne(state.rows, {id, cell});
      const ids = state.rows.ids.filter(candidate => candidate !== id);
      const at = afterId === undefined ? 0 : ids.indexOf(afterId) + 1;
      state.rows.ids = ids.toSpliced(at, 0, id);
    },
    cellRemoved: (state, action: PayloadAction<{readonly id: string; readonly name: string}>) => {
      rowsAdapter.removeOne(state.rows, action.payload.id);
      // A preview of a cell that's gone falls back to the notebook's first figure.
      if (state.preview === action.payload.name) {
        state.preview = undefined;
      }
    },
    cellMoved: (state, action: PayloadAction<{readonly id: string; readonly step: CellStep}>) => {
      const {id, step} = action.payload;
      const from = state.rows.ids.indexOf(id);
      const to = from + step;
      if (from === -1 || to < 0 || to >= state.rows.ids.length) {
        return;
      }
      state.rows.ids = state.rows.ids.toSpliced(from, 1).toSpliced(to, 0, id);
    },
    cellRenamed: (
      state,
      action: PayloadAction<{readonly id: string; readonly from: string; readonly to: string}>
    ) => {
      const row = state.rows.entities[action.payload.id];
      if (row !== undefined) {
        row.cell.name = action.payload.to;
        state.highestIssued = computeHighestIssued(state.highestIssued, action.payload.to);
      }
      if (state.preview === action.payload.from) {
        state.preview = action.payload.to;
      }
    },
    /** A cell's text changed outside an editor, as a rename rewrites a cell no editor shows. */
    cellSourceSet: (state, action: PayloadAction<{readonly id: string; readonly source: string}>) => {
      const row = state.rows.entities[action.payload.id];
      if (row !== undefined) {
        row.cell.source = action.payload.source;
      }
    }
  },
  selectors: {
    /** The shape of `notebookId`, or `undefined` while another notebook's is in the store. */
    selectShape: (state, notebookId: string): NotebookShape | undefined =>
      state.notebookId === notebookId ? state : undefined,
    selectRows: (state): readonly CellRow[] => rowSelectors.selectAll(state.rows)
  }
});

export const {
  notebookLaidOut,
  titleChanged,
  summaryChanged,
  cellAdded,
  cellRemoved,
  cellMoved,
  cellRenamed,
  cellSourceSet
} = notebookSlice.actions;

export const {selectShape, selectRows} = notebookSlice.selectors;

/*
 * Helpers.
 */

export function listShapeCells(shape: NotebookShape): readonly Cell[] {
  return rowSelectors.selectAll(shape.rows).map(row => row.cell);
}

function computeHighestIssued(highest: string, name: string): string {
  const number = readDefaultNameNumber(name);
  return BigInt(number) > BigInt(highest) ? number : highest;
}
