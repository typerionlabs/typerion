import {createEntityAdapter, createSelector, createSlice} from '@reduxjs/toolkit';
import type {EntityState, PayloadAction} from '@reduxjs/toolkit';
import {computeNotebookText} from '@typerionlabs/format/notebook-text';
import type {NotebookText, NotebookTextCell, PreparedTextMetadata} from '@typerionlabs/format/notebook-text';
import {parseBibtex} from '@typerionlabs/format/references';

import {notebookClosed} from '#/state/cells.ts';
import {createEntityState} from '#/state/entityState.ts';
import {cellRemoved, notebookLaidOut} from '#/state/notebook.ts';
import type {NotebookShape} from '#/state/notebook.ts';

/*
 * Types.
 */

export type TextCellEntry = PreparedTextMetadata & {readonly cellId: string};

export type TextState = {
  readonly notebookId: string | undefined;
  readonly cells: EntityState<TextCellEntry, string>;
  /** Stable row IDs are never reused during one layout, even if a name is reused. */
  readonly removedCellIds: Readonly<Record<string, true>>;
};

export type TextPrepared = TextCellEntry & {readonly notebookId: string};

type TextSelectorState = {readonly notebook: NotebookShape; readonly text: TextState};

/*
 * Constants.
 */

const cellsAdapter = createEntityAdapter<TextCellEntry, string>({selectId: cell => cell.cellId});
const initialState: TextState = {
  notebookId: undefined,
  cells: createEntityState<TextCellEntry>(),
  removedCellIds: {}
};

/*
 * Slice.
 */

export const textSlice = createSlice({
  name: 'text',
  initialState,
  reducers: {
    /** The view publishes only the trusted template it is currently displaying. */
    textPrepared: {
      prepare: ({notebookId, cellId, source, marks, notes, headings}: TextPrepared) => ({
        payload: {notebookId, cellId, source, marks, notes: notes.map(note => ({id: note.id})), headings}
      }),
      reducer: (state, action: PayloadAction<TextPrepared>) => {
        const {notebookId, cellId, source, marks, notes, headings} = action.payload;
        if (state.notebookId !== notebookId || state.removedCellIds[cellId] === true) {
          return;
        }
        cellsAdapter.setOne(state.cells, {cellId, source, marks, notes, headings});
      }
    },
    textUnprepared: (state, action: PayloadAction<Pick<TextPrepared, 'notebookId' | 'cellId'>>) => {
      const {notebookId, cellId} = action.payload;
      if (state.notebookId !== notebookId) {
        return;
      }
      cellsAdapter.removeOne(state.cells, cellId);
    }
  },
  extraReducers: builder => {
    builder.addCase(notebookLaidOut, (_state, action) => ({
      ...initialState,
      notebookId: action.payload.id,
      cells: createEntityState<TextCellEntry>()
    }));
    builder.addCase(notebookClosed, () => initialState);
    builder.addCase(cellRemoved, (state, action) => {
      cellsAdapter.removeOne(state.cells, action.payload.id);
      state.removedCellIds = {...state.removedCellIds, [action.payload.id]: true};
    });
  },
  selectors: {
    selectPreparedTextCell: (state, notebookId: string, cellId: string): TextCellEntry | undefined =>
      state.notebookId === notebookId ? state.cells.entities[cellId] : undefined
  }
});

export const {textPrepared, textUnprepared} = textSlice.actions;

/*
 * Selectors.
 */

export const {selectPreparedTextCell} = textSlice.selectors;

/** One selector per mounted notebook. Unrelated runtime and source edits keep its result stable. */
export function createSelectNotebookText() {
  const selectReferences = createSelector(
    [(state: TextSelectorState) => state.notebook.references],
    source => ({source, parsed: parseBibtex(source)})
  );
  const selectCells = createSelector(
    [
      (state: TextSelectorState) => state.notebook.rows.ids,
      (state: TextSelectorState) => state.text.cells.entities
    ],
    (ids, entities): readonly NotebookTextCell[] =>
      ids.flatMap(id => {
        const cell = entities[id];
        return cell === undefined ? [] : [{...cell, id, anchorPrefix: id}];
      })
  );
  return createSelector(
    [
      (state: TextSelectorState) => state.notebook.notebookId,
      (state: TextSelectorState) => state.text.notebookId,
      (_state: TextSelectorState, notebookId: string) => notebookId,
      (_state: TextSelectorState, _notebookId: string, idPrefix?: string) => idPrefix,
      selectCells,
      selectReferences
    ],
    (shapeId, textId, notebookId, idPrefix, cells, references): NotebookText | undefined => {
      if (shapeId !== notebookId || textId !== notebookId) {
        return undefined;
      }
      return computeNotebookText({cells, references, idPrefix});
    }
  );
}
