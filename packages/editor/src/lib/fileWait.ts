/*
 * The line a cell shows while an empty file input holds it, the same in Edit, Preview and a published
 * page. It names the input by the label a reader sees on it, never by its cell.
 */

import type {CellRun} from '#/runStates.ts';
import {useCellRun, useCellTurn} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Constants.
 */

/** A cell held by an empty file input, named by the input's label when it has one. */
export const FILE_WAIT_WORDS = {
  bare: 'Waiting for a file',
  labelled: (label: string) => `Waiting for a file in ${label}`
};

/*
 * Hooks.
 */

/**
 * A cell's run, whether it waits its turn in a run that was sent, and the line it shows while an empty
 * file input holds it, kept current as the cell that holds the input changes.
 */
export function useCellRunWithFileWait(
  runs: RunStore,
  cellName: string
): {
  readonly run: CellRun;
  readonly turn: ReturnType<typeof useCellTurn>;
  readonly fileWait: string | undefined;
} {
  const run = useCellRun(runs, cellName);
  const turn = useCellTurn(runs, cellName);
  const owner = useCellRun(runs, readFileWaitOwner(run, cellName));
  return {run, turn, fileWait: describeFileWait(run, owner)};
}

/*
 * Helpers.
 */

/**
 * The cell whose run holds the file input `run` waits on: the one the runtime named, or the cell
 * itself when nothing holds it, so a caller always has a run to read.
 */
export function readFileWaitOwner(run: CellRun, cellName: string): string {
  return run.waitingForFile ?? cellName;
}

/**
 * The line a failed or skipped cell shows in place of its error while an empty file input holds it, or
 * `undefined` when none does. `owner` is the run of the cell that holds the input, maybe `run` itself.
 */
export function describeFileWait(run: CellRun, owner: CellRun): string | undefined {
  if (run.waitingForFile === undefined || run.status === 'running' || run.stop === 'stopped') {
    return undefined;
  }
  const empty = owner.controls.find(control => control.kind === 'file' && control.value.length === 0);
  const label = empty?.label;
  return label === undefined ? FILE_WAIT_WORDS.bare : FILE_WAIT_WORDS.labelled(label);
}
