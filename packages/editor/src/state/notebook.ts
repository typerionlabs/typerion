/*
 * The open notebook's shape as its author edits it. CodeMirror owns live code. Markdown also lives
 * here so its preview follows typing.
 */

import {createEntityAdapter, createSelector, createSlice} from '@reduxjs/toolkit';
import type {EntityState, PayloadAction} from '@reduxjs/toolkit';
import type {Cell, Lock, LockEntry, Notebook, ReadPart, ViewShell} from '@typerionlabs/format';
import {findExportsCell} from '@typerionlabs/format/cells';
import type {DataSettings} from '@typerionlabs/format/data';
import {isDataCell} from '@typerionlabs/format/languages';

import {readDefaultNameNumber} from '#/cellNames.ts';
import {createEntityState} from '#/state/entityState.ts';

/*
 * Types.
 */

/** A cell and the id it keeps through a rename, which the page draws it by. */
export type CellRow = {readonly id: string; readonly cell: Cell};

/** The open notebook's shape, as the store holds it. */
export type NotebookShape = {
  /** The notebook this shape is of, or `undefined` before one opened. */
  readonly notebookId: string | undefined;
  /** Distinguishes fresh openings of the same saved notebook before their first layout. */
  readonly openingId: string | undefined;
  readonly title: string;
  readonly summary: string;
  readonly preview: string | undefined;
  readonly references: string;
  readonly lock: Pick<Lock, 'packages' | 'resolved'> | undefined;
  readonly rows: EntityState<CellRow, string>;
  /** The highest default-name number opened or issued on this page, as exact decimal text. */
  readonly highestIssued: string;
  /** The next new row's id. */
  readonly nextRow: number;
  /** Opening IDs remain reserved so deleted-row work never targets a new cell. */
  readonly openingRowIds: Readonly<Record<string, true>>;
};

export type CellStep = -1 | 1;

/*
 * Constants.
 */

const NEW_ROW_ID_PREFIX = 'new-';

const rowsAdapter = createEntityAdapter<CellRow, string>({selectId: row => row.id});

const initialState: NotebookShape = {
  notebookId: undefined,
  openingId: undefined,
  title: '',
  summary: '',
  preview: undefined,
  references: '',
  lock: undefined,
  rows: createEntityState<CellRow>(),
  highestIssued: '0',
  nextRow: 0,
  openingRowIds: {}
};

/*
 * Slice.
 */

export const notebookSlice = createSlice({
  name: 'notebook',
  initialState,
  reducers: {
    /** A notebook opened. Each cell's id is its name as opened, which a later rename leaves alone. */
    notebookLaidOut: (
      _state,
      action: PayloadAction<{
        readonly id: string;
        readonly openingId: string;
        readonly notebook: Notebook;
      }>
    ) => {
      const {id, openingId, notebook} = action.payload;
      const rows: CellRow[] = [];
      const openingRowIds: Record<string, true> = Object.create(null);
      let highestIssued = initialState.highestIssued;
      for (const cell of notebook.cells) {
        rows.push({id: cell.name, cell});
        openingRowIds[cell.name] = true;
        highestIssued = computeHighestIssued(highestIssued, cell.name);
      }
      return {
        ...initialState,
        notebookId: id,
        openingId,
        title: notebook.title,
        summary: notebook.summary,
        preview: notebook.preview,
        references: notebook.references,
        lock: {packages: notebook.lock.packages, resolved: notebook.lock.resolved},
        highestIssued,
        openingRowIds,
        rows: rowsAdapter.addMany(createEntityState<CellRow>(), rows)
      };
    },
    titleChanged: (state, action: PayloadAction<string>) => {
      state.title = action.payload;
    },
    summaryChanged: (state, action: PayloadAction<string>) => {
      state.summary = action.payload;
    },
    previewChanged: (state, action: PayloadAction<string | undefined>) => {
      state.preview = action.payload;
    },
    cellReadPartsChanged: (
      state,
      action: PayloadAction<{readonly id: string; readonly read: readonly ReadPart[] | undefined}>
    ) => {
      const row = state.rows.entities[action.payload.id];
      if (row !== undefined) {
        row.cell.read = action.payload.read === undefined ? undefined : [...action.payload.read];
      }
    },
    referencesChanged: (state, action: PayloadAction<string>) => {
      state.references = action.payload;
    },
    /** Each changed ecosystem replaces its full closure, so removed dependencies cannot linger. */
    packageLockUpdated: (state, action: PayloadAction<Pick<Lock, 'packages' | 'resolved'>>) => {
      if (state.lock === undefined) {
        return;
      }
      state.lock = {
        ...state.lock,
        packages: replaceLockTables(state.lock.packages, action.payload.packages),
        resolved: replaceLockTables(state.lock.resolved, action.payload.resolved)
      };
    },
    /** A new cell after the row `afterId`, or first with none. */
    cellAdded: (
      state,
      action: PayloadAction<{readonly afterId: string | undefined; readonly cell: Cell}>
    ) => {
      const {afterId, cell} = action.payload;
      let id: string;
      do {
        id = `${NEW_ROW_ID_PREFIX}${state.nextRow}`;
        state.nextRow += 1;
      } while (state.openingRowIds[id] === true);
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
    /** The rows in a new order, which names each row once. Any other list leaves the order alone. */
    cellsOrdered: (state, action: PayloadAction<readonly string[]>) => {
      const ids = action.payload;
      const isSameRows =
        ids.length === state.rows.ids.length && ids.every(id => Object.hasOwn(state.rows.entities, id));
      if (isSameRows && new Set(ids).size === ids.length) {
        state.rows.ids = [...ids];
      }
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
    /** CSV and its schema metadata change together, so saves never observe half an edit. */
    dataCellChanged: (
      state,
      action: PayloadAction<{readonly id: string; readonly source: string; readonly settings: DataSettings}>
    ) => {
      const row = state.rows.entities[action.payload.id];
      if (!isDataCell(row?.cell)) {
        return;
      }
      const {source, settings} = action.payload;
      row.cell.source = source;
      row.cell.key = settings.key;
      row.cell.set = [...settings.set];
      row.cell.types = settings.types.map(entry => ({...entry}));
    },
    /**
     * The cell's fields other than its name, source and `read` parts, as `cell` has them, such as its
     * classes, attributes and shell. A cell of another language keeps its own.
     */
    cellFieldsChanged: (state, action: PayloadAction<{readonly id: string; readonly cell: Cell}>) => {
      const {id, cell} = action.payload;
      const row = state.rows.entities[id];
      if (row !== undefined && row.cell.language === cell.language) {
        const kept = {name: row.cell.name, source: row.cell.source, read: row.cell.read};
        rowsAdapter.updateOne(state.rows, {id, changes: {cell: {...cell, ...kept}}});
      }
    },
    /** One part of a view cell's shell, as its editor has it. A cell without a shell keeps having none. */
    cellShellChanged: (
      state,
      action: PayloadAction<{readonly id: string; readonly part: keyof ViewShell; readonly text: string}>
    ) => {
      const {id, part, text} = action.payload;
      const row = state.rows.entities[id];
      if (row?.cell.shell !== undefined) {
        row.cell.shell = {...row.cell.shell, [part]: text};
      }
    },
    /** Prose follows typing. External edits also update code that has no mounted editor. */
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
    selectRows: (state): readonly CellRow[] => rowSelectors.selectAll(state.rows),
    /** The name of the cell whose exports are the notebook's, which follows every move and edit. */
    selectExportsCellName: (state): string | undefined => selectExportsCellNameOfRows(state.rows),
    /** Each language the notebook's cells are in, once. */
    selectCellLanguages: (state): readonly Cell['language'][] => selectCellLanguagesOfRows(state.rows)
  }
});

export const {
  notebookLaidOut,
  titleChanged,
  summaryChanged,
  previewChanged,
  cellReadPartsChanged,
  referencesChanged,
  packageLockUpdated,
  cellAdded,
  cellRemoved,
  cellMoved,
  cellsOrdered,
  cellRenamed,
  cellSourceSet,
  cellFieldsChanged,
  cellShellChanged,
  dataCellChanged
} = notebookSlice.actions;

/*
 * Selectors.
 */

const rowSelectors = rowsAdapter.getSelectors();

/** Read once per change to the rows, since every cell asks. */
const selectExportsCellNameOfRows = createSelector(
  [rowSelectors.selectAll],
  rows => findExportsCell(rows.map(row => row.cell))?.name
);

const selectCellLanguagesOfRows = createSelector([rowSelectors.selectAll], rows => [
  ...new Set(rows.map(row => row.cell.language))
]);

export const {selectShape, selectRows, selectExportsCellName, selectCellLanguages} = notebookSlice.selectors;

/*
 * Helpers.
 */

export function listShapeCells(shape: NotebookShape): readonly Cell[] {
  return rowSelectors.selectAll(shape.rows).map(row => row.cell);
}

/** The file model represents empty ecosystems by omission. */
function replaceLockTables(previous: Lock['packages'], replacements: Lock['packages']): Lock['packages'] {
  const next: Record<string, Readonly<Record<string, LockEntry>>> = {...previous, ...replacements};
  for (const [ecosystem, entries] of Object.entries(replacements)) {
    if (Object.keys(entries).length === 0) {
      delete next[ecosystem];
    }
  }
  return next;
}

function computeHighestIssued(highest: string, name: string): string {
  const number = readDefaultNameNumber(name);
  return BigInt(number) > BigInt(highest) ? number : highest;
}
