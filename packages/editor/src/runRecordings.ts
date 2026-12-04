/*
 * What a run finds that a cell's file records: an R cell's shared names with their types, and a SQL
 * cell's result columns. The cells that read them are typed by them, and a query's hover and completion
 * name its columns. A run is not an edit: what it records is checked at once, and saved only in a notebook
 * edited this session, so opening and running a notebook never changes its file, and an edited one's
 * file never keeps what an older run found.
 */

import type {Cell, Notebook} from '@typerionlabs/format';
import type {RuntimeMessage} from '@typerionlabs/runtime';
import {useEffect, useEffectEvent} from 'react';

import type {RunStore, RuntimeReport} from '#/runStore.ts';
import type {CellRow} from '#/state/notebook.ts';

/**
 * Passes on what each run of the page's current runtime finds for its cell's file, when it changed.
 * @sideEffect Subscribes to the runtime's messages.
 */
export function useRunRecordings(page: {
  readonly runs: RunStore;
  readonly frameKey: number;
  readonly readNotebook: () => Notebook;
  readonly readRows: () => readonly CellRow[] | undefined;
  readonly noteRecording: (rowId: string, cell: Cell) => void;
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
    page.noteRecording(row.id, recorded);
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
  if (cell === undefined) {
    return undefined;
  }
  switch (cell.language) {
    case 'sql':
      return message.columns === undefined || checkIsSame(cell.columns, message.columns)
        ? undefined
        : {...cell, columns: message.columns};
    case 'r': {
      const {rShares} = message;
      if (rShares === undefined || cell.source !== rShares.source) {
        return undefined;
      }
      return checkIsSame(cell.shares, rShares.shares) ? undefined : {...cell, shares: rShares.shares};
    }
    case 'ts':
    case 'py':
    case 'lua':
    case 'md':
    case 'data':
      return undefined;
    default:
      throw new Error(`Unknown cell: ${String(cell satisfies never)}.`);
  }
}

function checkIsSame(recorded: unknown, found: unknown): boolean {
  return JSON.stringify(recorded) === JSON.stringify(found);
}
