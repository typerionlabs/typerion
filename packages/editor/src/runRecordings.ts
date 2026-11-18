/*
 * What a run finds that a cell's file records: an R cell's shared names with their types, and a SQL
 * cell's result columns. The cells that read them are typed by them, and a query's hover and completion
 * name its columns. A run that finds what the cell already records changes nothing, so running a
 * notebook as it was saved never edits it.
 */

import type {Cell, Notebook} from '@typerionlabs/format';
import type {RuntimeMessage} from '@typerionlabs/runtime';
import {useEffect, useEffectEvent} from 'react';

import type {RunStore, RuntimeReport} from '#/runStore.ts';
import {cellFieldsChanged} from '#/state/notebook.ts';
import type {CellRow} from '#/state/notebook.ts';
import type {EditorDispatch} from '#/state/store.ts';

/**
 * Keeps what each run of the page's current runtime finds for its cell's file, and saves and checks the
 * notebook when that changed, as an edit does.
 * @sideEffect Subscribes to the runtime's messages, and changes the cells' recorded fields.
 */
export function useRunRecordings(page: {
  readonly runs: RunStore;
  readonly frameKey: number;
  readonly readNotebook: () => Notebook;
  readonly readRows: () => readonly CellRow[] | undefined;
  readonly dispatch: EditorDispatch;
  readonly noteCellsChange: () => void;
}): void {
  const keepRecordings = useEffectEvent(({message, runtimeKey}: RuntimeReport): void => {
    if (message.type !== 'cell-finished' || runtimeKey !== page.frameKey) {
      return;
    }
    const row = page.readRows()?.find(candidate => candidate.cell.name === message.name);
    const cell = page.readNotebook().cells.find(candidate => candidate.name === message.name);
    const recorded = computeRecordedCell(cell, message);
    if (row === undefined || recorded === undefined) {
      return;
    }
    page.dispatch(cellFieldsChanged({id: row.id, cell: recorded}));
    page.noteCellsChange();
  });
  useEffect(() => page.runs.subscribeRuntimeMessages(keepRecordings), [page.runs]);
}

/*
 * Helpers.
 */

/**
 * The cell with what its run found, or `undefined` when there's nothing new to record. An R cell's
 * shares hold only for the source that ran, since R reports them for that source.
 */
export function computeRecordedCell(
  cell: Cell | undefined,
  message: Extract<RuntimeMessage, {readonly type: 'cell-finished'}>
): Cell | undefined {
  if (cell?.language === 'sql' && message.columns !== undefined) {
    return checkIsSame(cell.columns, message.columns) ? undefined : {...cell, columns: message.columns};
  }
  const {rShares} = message;
  if (cell?.language !== 'r' || rShares === undefined || cell.source !== rShares.source) {
    return undefined;
  }
  return checkIsSame(cell.shares, rShares.shares) ? undefined : {...cell, shares: rShares.shares};
}

function checkIsSame(recorded: unknown, found: unknown): boolean {
  return JSON.stringify(recorded) === JSON.stringify(found);
}
