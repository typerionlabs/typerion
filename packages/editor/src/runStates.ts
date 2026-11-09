/*
 * What the editor shows of each cell's last run, folded from the runtime's messages. The values stay in
 * the runtime. This holds only what it reported of them.
 */

import type {
  ControlDescriptor,
  ControlSnapshot,
  ControlValue,
  DisplayValue,
  LegendEntry,
  LogLevel,
  RuntimeMessage,
  TableMatch
} from '@typerionlabs/runtime';
import {MAX_LOG_ENTRIES} from '@typerionlabs/runtime/schemas';

import {applyControlValue} from '#/controlValues.ts';
import type {TextRunOutput} from '#/textTemplate.ts';

/*
 * Types.
 */

export type RunSources = ReadonlyMap<string, NonNullable<CellRun['textSource']>>;

export type CellRun = {
  readonly status: 'idle' | 'running' | 'finished' | 'failed' | 'skipped';
  /** Advances only when the runtime commits a successful output, not on reader moves or failures. */
  readonly completedRevision: number;
  readonly durationMs: number | undefined;
  readonly exports: Extract<RuntimeMessage, {type: 'cell-finished'}>['exports'];
  readonly error: string | undefined;
  readonly blockedBy: string | undefined;
  /** A skipped run's checked source also owns its later reactive recovery. */
  readonly textSource: Pick<TextRunOutput, 'source' | 'expressions'> | undefined;
  readonly text: TextRunOutput | undefined;
  readonly logs: readonly {readonly level: LogLevel; readonly text: string}[];
  /** The oldest entries the log left out, which it says it did. */
  readonly omittedLogs: number;
  /** The controls the cell drew, at their values as they stand. */
  readonly controls: readonly ControlDescriptor[];
  /** Canonical author/export identities and values, retained separately from display labels. */
  readonly controlState: readonly ControlSnapshot[];
  /** What the cell's view says its inks stand for, as page text beside it. */
  readonly legend: readonly LegendEntry[];
  /** The figure the cell's last run shows, which stays up while the cell runs again. */
  readonly display: DisplayValue | undefined;
  /** The rows a reader picked from the cell's table, as their `revision`th change. */
  readonly picks: TablePicks;
  /** Whether the reader stopped the run, which its failure then says instead of the runtime's words. */
  readonly stop: 'none' | 'asked' | 'stopped';
  /**
   * The log and legend of the run under way, which take the last run's place when it ends, so a rerun,
   * as each tick of a playing clock makes, never blanks them while it runs.
   */
  readonly next:
    | {readonly logs: CellRun['logs']; readonly omittedLogs: number; readonly legend: CellRun['legend']}
    | undefined;
};

/** Picks are explicit identities or a filter match. `dropped` counts picks a rerun could not retain. */
export type TablePicks = {
  readonly rowIds: readonly string[];
  readonly revision: number;
  readonly dropped: number;
  /** When present, replaces `rowIds` without enumerating every matched row. */
  readonly match?: TableMatch;
};

export type NotebookRun = {
  readonly cells: ReadonlyMap<string, CellRun>;
  /** Queued requests may reach the same cell with different expression orders. */
  readonly sourcesByRun: ReadonlyMap<number, RunSources>;
  /** An error thrown outside any cell's run, as by a timer. */
  readonly uncaught: string | undefined;
  /**
   * Each control's value a reader sent that no run has drawn yet, by `controlKey`. A run that started
   * before the move draws the control at its old value, which the sent one stays over until a run
   * draws it, so a field being typed in never jumps back.
   */
  readonly sent: ReadonlyMap<string, ControlValue>;
};

/*
 * Constants.
 */

export const IDLE_RUN: CellRun = {
  status: 'idle',
  completedRevision: 0,
  durationMs: undefined,
  exports: [],
  error: undefined,
  blockedBy: undefined,
  textSource: undefined,
  text: undefined,
  logs: [],
  omittedLogs: 0,
  controls: [],
  controlState: [],
  legend: [],
  display: undefined,
  picks: {rowIds: [], revision: 0, dropped: 0},
  stop: 'none',
  next: undefined
};

export const NO_RUN: NotebookRun = {
  cells: new Map(),
  sourcesByRun: new Map(),
  uncaught: undefined,
  sent: new Map()
};

const FRESH_NEXT = {logs: [], omittedLogs: 0, legend: []};

/*
 * Helpers.
 */

/** Captures checked sources under the request whose results use them. */
export function prepareRunSources(run: NotebookRun, runId: number, sources: RunSources): NotebookRun {
  return {...run, sourcesByRun: new Map(run.sourcesByRun).set(runId, sources)};
}

/**
 * `run` after `message`. A cell keeps everything it shows while it runs again, so a quick rerun never
 * blanks its output, and each run's log and legend replace the last run's once it ends.
 */
export function applyRuntimeMessage(run: NotebookRun, message: RuntimeMessage): NotebookRun {
  switch (message.type) {
    case 'cell-started':
      return updateCell(run, message.name, cell => ({
        ...cell,
        status: 'running',
        stop: 'none',
        textSource: readRequestTextSource(run, message, cell),
        next: FRESH_NEXT
      }));
    case 'cell-finished': {
      const previous = run.cells.get(message.name)?.controlState ?? [];
      return drawSentControls(
        updateCell(run, message.name, cell => ({
          ...settleNext(cell),
          status: 'finished',
          completedRevision: cell.completedRevision + 1,
          durationMs: message.durationMs,
          exports: message.exports,
          error: undefined,
          blockedBy: undefined,
          controls: message.controls,
          controlState: message.controlState ?? [],
          display: message.display
        })),
        message.name,
        previous
      );
    }
    case 'cell-failed':
      return updateCell(run, message.name, cell => ({
        ...settleNext(cell),
        status: 'failed',
        stop: cell.stop === 'asked' ? 'stopped' : 'none',
        durationMs: message.durationMs,
        exports: [],
        error: message.error,
        blockedBy: undefined,
        display: undefined
      }));
    case 'cell-skipped':
      // The runtime keeps a table's picks while its cell can't run, so they hold here too.
      return updateCell(run, message.name, cell => ({
        ...IDLE_RUN,
        status: 'skipped',
        completedRevision: cell.completedRevision,
        blockedBy: message.blockedBy,
        picks: cell.picks,
        controlState: cell.controlState,
        textSource: readRequestTextSource(run, message, cell),
        text: cell.text
      }));
    case 'cell-text':
      return updateCell(run, message.name, cell => {
        if (cell.textSource === undefined) {
          throw new Error('Text output arrived before its checked source was prepared.');
        }
        return {...cell, text: {...cell.textSource, values: message.values}};
      });
    case 'cell-log':
      return updateCell(run, message.name, cell => appendLog(cell, message.entries, message.omitted));
    case 'cell-legend':
      return updateCell(run, message.name, cell =>
        cell.next === undefined
          ? {...cell, legend: message.entries}
          : {...cell, next: {...cell.next, legend: message.entries}}
      );
    case 'exports-changed':
      // A signal the cell exports changed after its run, as a picked table's does, so its preview moves.
      return updateCell(run, message.name, cell => ({
        ...cell,
        exports: cell.exports.map(
          entry => message.exports.find(changed => changed.name === entry.name) ?? entry
        )
      }));
    case 'control-changed': {
      // The cell's own code set it, which outranks any move still on its way.
      const sent = new Map(run.sent);
      sent.delete(controlKey(message.name, message.controlId));
      return setControlValue({...run, sent}, message.name, message.controlId, message.value);
    }
    case 'table-selection':
      // Only the answer to the reader's latest change says what stays picked.
      return updateCell(run, message.name, cell =>
        cell.picks.revision <= message.revision
          ? {
              ...cell,
              picks: {rowIds: message.rowIds, revision: message.revision, dropped: message.droppedCount}
            }
          : cell
      );
    case 'table-match':
      return updateCell(run, message.name, cell =>
        cell.picks.revision <= message.revision
          ? {
              ...cell,
              picks: {
                rowIds: [],
                match: message.match,
                revision: message.revision,
                dropped: message.droppedCount
              }
            }
          : cell
      );
    case 'run-finished':
      return finishRunSources(run, message.runId);
    case 'uncaught':
      return {...run, uncaught: message.error};
    default:
      return run;
  }
}

/** `run` with the reader's Stop of a cell's run under way, which its failure then reports. */
export function askToStop(run: NotebookRun, cellName: string): NotebookRun {
  return updateCell(run, cellName, cell => (cell.status === 'running' ? {...cell, stop: 'asked'} : cell));
}

/** The revision the reader's next change to a cell's picks takes, which the runtime is sent with it. */
export function readNextPickRevision(run: NotebookRun, cellName: string): number {
  return (run.cells.get(cellName)?.picks.revision ?? 0) + 1;
}

/** `run` with the reader's picks from a cell's table, as their `revision`th change. */
export function pickTableRows(
  run: NotebookRun,
  cellName: string,
  rowIds: readonly string[],
  revision: number
): NotebookRun {
  return updateCell(run, cellName, cell =>
    revision > cell.picks.revision ? {...cell, picks: {rowIds, revision, dropped: 0}} : cell
  );
}

/** `run` with every row a filter keeps picked, without enumerating its identities. */
export function pickTableMatch(
  run: NotebookRun,
  cellName: string,
  match: TableMatch,
  revision: number
): NotebookRun {
  return updateCell(run, cellName, cell =>
    revision > cell.picks.revision ? {...cell, picks: {rowIds: [], match, revision, dropped: 0}} : cell
  );
}

/** `run` with a reader's move drawn at once, and held over older runs until a run draws it. */
export function sendControlValue(
  run: NotebookRun,
  cellName: string,
  controlId: number,
  value: ControlValue
): NotebookRun {
  const sent = new Map(run.sent).set(controlKey(cellName, controlId), value);
  return setControlValue({...run, sent}, cellName, controlId, value);
}

function readRequestTextSource(
  run: NotebookRun,
  message: Extract<RuntimeMessage, {type: 'cell-started' | 'cell-skipped'}>,
  cell: CellRun
): CellRun['textSource'] {
  const sources = run.sourcesByRun.get(message.runId);
  return sources === undefined ? cell.textSource : sources.get(message.name);
}

/** Completed requests also retire earlier sources whose host results may have been evicted. */
function finishRunSources(run: NotebookRun, runId: number): NotebookRun {
  let sourcesByRun: Map<number, RunSources> | undefined;
  for (const pendingRunId of run.sourcesByRun.keys()) {
    if (pendingRunId > runId) {
      continue;
    }
    sourcesByRun ??= new Map(run.sourcesByRun);
    sourcesByRun.delete(pendingRunId);
  }
  if (sourcesByRun === undefined) {
    return run;
  }
  return {...run, sourcesByRun: sourcesByRun.size === 0 ? NO_RUN.sourcesByRun : sourcesByRun};
}

function setControlValue(
  run: NotebookRun,
  cellName: string,
  controlId: number,
  value: ControlValue
): NotebookRun {
  return updateCell(run, cellName, cell => ({
    ...cell,
    controls: cell.controls.map(control =>
      control.id === controlId ? applyControlValue(control, value) : control
    ),
    controlState: cell.controlState.map(control =>
      control.id === controlId ? setSnapshotValue(control, value) : control
    )
  }));
}

/**
 * The cell's controls as its run drew them, except where a sent value is newer. A run that drew the sent
 * value acknowledges it, which stops holding it.
 */
function drawSentControls(
  run: NotebookRun,
  cellName: string,
  previous: readonly ControlSnapshot[]
): NotebookRun {
  const cell = run.cells.get(cellName);
  if (cell === undefined) {
    return run;
  }
  const sent = new Map(run.sent);
  const controls = cell.controls.map(control => {
    const key = controlKey(cellName, control.id);
    const value = sent.get(key);
    if (value === undefined) {
      return control;
    }
    const before = previous.find(snapshot => snapshot.id === control.id);
    const snapshot = cell.controlState.find(candidate => candidate.id === control.id);
    if (!checkIsSameControl(before, snapshot)) {
      sent.delete(key);
      return control;
    }
    const drawn = applyControlValue(control, value);
    const isAcknowledged =
      snapshot === undefined
        ? JSON.stringify(drawn) === JSON.stringify(control)
        : JSON.stringify(setSnapshotValue(snapshot, value).value) === JSON.stringify(snapshot.value);
    if (isAcknowledged) {
      sent.delete(key);
    }
    return drawn;
  });
  const controlState = cell.controlState.map(snapshot => {
    const value = sent.get(controlKey(cellName, snapshot.id));
    return value === undefined ? snapshot : setSnapshotValue(snapshot, value);
  });
  return updateCell({...run, sent}, cellName, () => ({...cell, controls, controlState}));
}

function checkIsSameControl(
  before: ControlSnapshot | undefined,
  after: ControlSnapshot | undefined
): boolean {
  if (before === undefined || after === undefined) {
    return before === after;
  }
  return before.kind === after.kind && before.label === after.label && before.exportName === after.exportName;
}

/** A partial play/pause move keeps the clock's elapsed time unless the reader explicitly resets it. */
function setSnapshotValue(snapshot: ControlSnapshot, value: ControlValue): ControlSnapshot {
  if (
    snapshot.kind === 'play' &&
    typeof snapshot.value === 'object' &&
    !Array.isArray(snapshot.value) &&
    typeof value === 'object' &&
    !Array.isArray(value)
  ) {
    return {...snapshot, value: {...snapshot.value, ...value}};
  }
  return {...snapshot, value};
}

function controlKey(cellName: string, controlId: number): string {
  return `${cellName}#${controlId}`;
}

/** The run under way's log and legend, in the last run's place. */
function settleNext(cell: CellRun): CellRun {
  return cell.next === undefined ? cell : {...cell, ...cell.next, next: undefined};
}

/**
 * Past the runtime's own cap, the oldest entries go, and are counted. A log written after its run
 * ended, as by a timer, joins the shown log.
 */
function appendLog(cell: CellRun, entries: CellRun['logs'], omitted: number): CellRun {
  const target = cell.next ?? cell;
  const logs = [...target.logs, ...entries];
  const dropped = Math.max(0, logs.length - MAX_LOG_ENTRIES);
  const appended = {logs: logs.slice(dropped), omittedLogs: target.omittedLogs + omitted + dropped};
  return cell.next === undefined ? {...cell, ...appended} : {...cell, next: {...cell.next, ...appended}};
}

function updateCell(run: NotebookRun, cellName: string, update: (cell: CellRun) => CellRun): NotebookRun {
  const cells = new Map(run.cells);
  cells.set(cellName, update(run.cells.get(cellName) ?? IDLE_RUN));
  return {...run, cells};
}
