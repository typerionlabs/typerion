/*
 * What the editor shows of each cell's last run, folded from the runtime's messages. The values stay in
 * the runtime. This holds only what it reported of them.
 */

import type {LogLevel, RuntimeMessage} from '@typerionlabs/runtime';
import {MAX_LOG_ENTRIES} from '@typerionlabs/runtime/schemas';

/*
 * Types.
 */

export type CellRun = {
  readonly status: 'idle' | 'running' | 'finished' | 'failed' | 'skipped';
  readonly durationMs: number | undefined;
  readonly exports: Extract<RuntimeMessage, {type: 'cell-finished'}>['exports'];
  readonly error: string | undefined;
  readonly blockedBy: string | undefined;
  readonly logs: readonly {readonly level: LogLevel; readonly text: string}[];
  /** The oldest entries the log left out, which it says it did. */
  readonly omittedLogs: number;
};

export type NotebookRun = {
  readonly cells: ReadonlyMap<string, CellRun>;
  /** An error thrown outside any cell's run, as by a timer. */
  readonly uncaught: string | undefined;
};

/*
 * Constants.
 */

export const IDLE_RUN: CellRun = {
  status: 'idle',
  durationMs: undefined,
  exports: [],
  error: undefined,
  blockedBy: undefined,
  logs: [],
  omittedLogs: 0
};

export const NO_RUN: NotebookRun = {cells: new Map(), uncaught: undefined};

/*
 * Helpers.
 */

/**
 * `run` after `message`. A cell keeps its last answer while it runs again, so a quick re-run never
 * blanks its output, and starts a fresh log, so each run's log is its own.
 */
export function applyRuntimeMessage(run: NotebookRun, message: RuntimeMessage): NotebookRun {
  switch (message.type) {
    case 'cell-started':
      return updateCell(run, message.name, cell => ({...cell, status: 'running', logs: [], omittedLogs: 0}));
    case 'cell-finished':
      return updateCell(run, message.name, cell => ({
        ...cell,
        status: 'finished',
        durationMs: message.durationMs,
        exports: message.exports,
        error: undefined,
        blockedBy: undefined
      }));
    case 'cell-failed':
      return updateCell(run, message.name, cell => ({
        ...cell,
        status: 'failed',
        durationMs: message.durationMs,
        exports: [],
        error: message.error,
        blockedBy: undefined
      }));
    case 'cell-skipped':
      return updateCell(run, message.name, () => ({
        ...IDLE_RUN,
        status: 'skipped',
        blockedBy: message.blockedBy
      }));
    case 'cell-log':
      return updateCell(run, message.name, cell => appendLog(cell, message.entries, message.omitted));
    case 'uncaught':
      return {...run, uncaught: message.error};
    default:
      return run;
  }
}

/** Past the runtime's own cap, the oldest entries go, and are counted. */
function appendLog(cell: CellRun, entries: CellRun['logs'], omitted: number): CellRun {
  const logs = [...cell.logs, ...entries];
  const dropped = Math.max(0, logs.length - MAX_LOG_ENTRIES);
  return {...cell, logs: logs.slice(dropped), omittedLogs: cell.omittedLogs + omitted + dropped};
}

function updateCell(run: NotebookRun, cellName: string, update: (cell: CellRun) => CellRun): NotebookRun {
  const cells = new Map(run.cells);
  cells.set(cellName, update(run.cells.get(cellName) ?? IDLE_RUN));
  return {...run, cells};
}
