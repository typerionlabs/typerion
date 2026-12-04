import type {ControlValue, RuntimeHost, TableMatch} from '@typerionlabs/runtime';

import type {PickOutcome} from '#/DataTable.tsx';
import {withRunAnnouncer} from '#/lib/runAnnouncerLoad.ts';
import {
  pickTableMatch,
  pickTableRows,
  holdUnsentMove,
  readNextPickRevision,
  sendControlValue
} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';

/**
 * A move made while no ready runtime can take it is shown and kept, and reaches the cell once its next
 * run has made the control.
 * @sideEffect Sends admitted input to the runtime before showing the move, and lets its reruns speak.
 */
export function changeReaderControl(
  runtime: RuntimeHost | undefined,
  runs: RunStore,
  cellName: string,
  controlId: number,
  value: ControlValue
): void {
  const run = runs.read();
  const cell = run.cells.get(cellName);
  const isRecordedControl =
    cell?.hasRecordedResult === true && !cell.controlState.some(control => control.id === controlId);
  // File choices already wait in the host until their live field exists.
  const shouldSend = !isRecordedControl || (typeof value === 'object' && 'files' in value);
  const isTaken = runtime !== undefined && run.load === 'ready' && shouldSend;
  noteAct(runs);
  if (shouldSend) {
    runtime?.setControl(cellName, controlId, value);
  }
  runs.update(current => {
    const moved = sendControlValue(current, cellName, controlId, value);
    return isTaken ? moved : holdUnsentMove(moved, cellName, controlId);
  });
}

/**
 * @sideEffect Admits table picks before showing them, retaining a refused selection, and lets their
 * reruns speak.
 */
export function pickRows(
  runtime: RuntimeHost | undefined,
  runs: RunStore,
  cellName: string,
  rowIds: readonly string[]
): PickOutcome {
  const revision = readNextPickRevision(runs.read(), cellName);
  noteAct(runs);
  try {
    runtime?.setTableSelection(cellName, rowIds, revision);
  } catch {
    return 'refused';
  }
  runs.update(current => pickTableRows(current, cellName, rowIds, revision));
  return 'sent';
}

/**
 * @sideEffect Admits a table match before showing it, retaining a refused selection, and lets its
 * reruns speak.
 */
export function matchRows(
  runtime: RuntimeHost | undefined,
  runs: RunStore,
  cellName: string,
  match: TableMatch
): PickOutcome {
  const revision = readNextPickRevision(runs.read(), cellName);
  noteAct(runs);
  try {
    runtime?.setTableMatch(cellName, match, revision);
  } catch {
    return 'refused';
  }
  runs.update(current => pickTableMatch(current, cellName, match, revision));
  return 'sent';
}

/*
 * Helpers.
 */

/**
 * Lets the reruns a reader's act sets off speak. The announcer loads apart from a reader page's first
 * load, and is there by the time a reader acts, as it loads while the page's first run starts.
 * @sideEffect Updates the page's run announcer.
 */
function noteAct(runs: RunStore): void {
  withRunAnnouncer(runs, announcer => announcer.noteAct());
}
