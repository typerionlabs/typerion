/*
 * What the editor shows of each cell's last run, folded from the runtime's messages. The values stay in
 * the runtime. This holds only what it reported of them.
 */

import {
  checkIsControlValue,
  type ControlDescriptor,
  type ControlSnapshot,
  type ControlValue,
  type DeferredFigure,
  type DisplayValue,
  type LegendEntry,
  type LogLevel,
  type RuntimeLoad,
  type RuntimeMessage,
  type TableMatch
} from '@typerionlabs/runtime';
import type {RecordedCellSizing} from '@typerionlabs/runtime/recording';
import {MAX_LOG_ENTRIES} from '@typerionlabs/runtime/schemas';

import {applyControlValue} from '#/controlValues.ts';
import type {ResultInputs} from '#/resultFreshness.ts';
import {createRunLoading} from '#/runLoading.ts';
import type {RunLoadingView} from '#/runLoading.ts';
import {FROZEN_NOTICE, LOST_NOTICE} from '#/runningRecord.ts';
import type {TextRunOutput} from '#/textTemplate.ts';

/*
 * Types.
 */

export type RunSources = ReadonlyMap<string, NonNullable<CellRun['textSource']>>;

/** Distinguishes a press awaiting checks from a body already admitted to the execution queue. */
export type CellTurn = 'requested' | 'queued' | 'not queued';

/** What a cell's first run downloaded for its packages, and which packages brought it. */
export type PackageCost = {readonly packages: readonly string[]; readonly bytes: number};

export type CellRun = {
  readonly status: 'idle' | 'running' | 'finished' | 'failed' | 'skipped';
  /** The host's monotonic execution start, shared by author and reader Stop deadlines. */
  readonly startedAtMs: number | undefined;
  readonly loadingRunId: number | undefined;
  readonly loading: RunLoadingView | undefined;
  /** Advances only when the runtime commits a successful output, not on reader moves or failures. */
  readonly completedRevision: number;
  /** A successful published recording stays identifiable until a live result replaces it. */
  readonly hasRecordedResult: boolean;
  /** The checked inputs behind the last successful result, retained through failures. */
  readonly resultInputs: ResultInputs | undefined;
  readonly outdated:
    | 'code'
    | readonly {readonly name: string; readonly kind: 'changed' | 'removed' | 'clock'}[]
    | undefined;
  /**
   * What the run under way will leave its result outdated by, as `outdated` reads a finished one. A rerun
   * of code edited since it ran can't freshen its result.
   */
  readonly runningOutdated: CellRun['outdated'];
  readonly durationMs: number | undefined;
  readonly exports: Extract<RuntimeMessage, {type: 'cell-finished'}>['exports'];
  /** The global names the last run's body made, which the cell asks to share with `export` instead. */
  readonly leakedGlobals: readonly string[];
  readonly error: string | undefined;
  /**
   * What a skipped run waited on: a cell's name, or an imported cell's spelling, such as
   * `typerion:examples/stars/light`, for the imported cell that failed.
   */
  readonly blockedBy: string | undefined;
  /** The actual reachable chooser holding a failed or skipped body, while `error` stays intact. */
  readonly waitingForFile: string | undefined;
  /**
   * The erring cell above this one that kept it out of the last run, which it waits on until a run
   * reaches it.
   */
  readonly waitingOn: string | undefined;
  /** A skipped run's checked source also owns its later reactive recovery. */
  readonly textSource: Pick<TextRunOutput, 'expressions'> | undefined;
  readonly text: TextRunOutput | undefined;
  readonly logs: readonly {readonly level: LogLevel; readonly text: string}[];
  /** The oldest entries the log left out, which it says it did. */
  readonly omittedLogs: number;
  /** The controls the cell drew, at their values as they stand. */
  readonly controls: readonly ControlDescriptor[];
  /** Live recovery values retain canonical author/export identities, independently of body reads. */
  readonly controlState: readonly ControlSnapshot[];
  /** What the cell's view says its inks stand for, as page text beside it. */
  readonly legend: readonly LegendEntry[];
  /** What the cell's view says now, as page text under it, its lines separated by newlines. */
  readonly readout: string | undefined;
  /** The caption the cell's view set, as page text under it. */
  readonly caption: string | undefined;
  /** The figure the cell's last run shows, which stays up while the cell runs again. */
  readonly display: DisplayValue | DeferredFigure | undefined;
  /** A reader's recorded height of the cell's frames against their width, which each holds until it draws. */
  readonly sizing: RecordedCellSizing | undefined;
  /** The saved view stays visible until its first live output commits. */
  readonly viewImage:
    | {
        readonly url: string;
        readonly description: string;
        /** The box widths the picture was taken at. */
        readonly widths?: readonly number[] | undefined;
        /** Each capture's height, in the order of `widths`, when the page crops the picture to one. */
        readonly heights?: readonly number[] | undefined;
      }
    | undefined;
  /**
   * What the cell's first run downloaded for its packages, which stays through every later run, since
   * a run that installs nothing reports nothing.
   */
  readonly packageCost: PackageCost | undefined;
  /** The rows a reader picked from the cell's table, as their `revision`th change. */
  readonly picks: TablePicks;
  /** Whether the reader stopped the run, which its failure then says instead of the runtime's words. */
  readonly stop: 'none' | 'asked' | 'stopped';
  /**
   * The log and page text of the run under way, which take the last run's place when it ends, so a
   * rerun, as each tick of a playing clock makes, never blanks them while it runs.
   */
  readonly next: (Pick<CellRun, 'logs' | 'omittedLogs'> & PageText) | undefined;
  /**
   * Which runtime incarnation drew the cell's view. A rename that keeps the cell's run keeps it, so its
   * view frame follows the new name. One that retires the run changes it, so the view gets a new frame.
   */
  readonly viewIdentity: number;
};

/** What a view says as page text under its frame. */
export type PageText = Pick<CellRun, 'legend' | 'readout' | 'caption'>;

/** Picks are explicit identities or a filter match. `dropped` counts picks a rerun could not retain. */
export type TablePicks = {
  readonly rowIds: readonly string[];
  readonly revision: number;
  readonly dropped: number;
  /** When present, replaces `rowIds` without enumerating every matched row. */
  readonly match?: TableMatch;
};

type FileChoice = Extract<ControlValue, {readonly files: readonly File[]}>;

export type NotebookRun = {
  readonly cells: ReadonlyMap<string, CellRun>;
  /** Run intent stays visible while checking and restoring the runtime before admission. */
  readonly preparing: ReadonlyMap<symbol, ReadonlySet<string>>;
  readonly resultSources: ReadonlyMap<string, string>;
  readonly resultInputsByRun: ReadonlyMap<number, ResultInputs>;
  /** How an author would write each imported module the latest admitted run captured. */
  readonly spellingByModule: ReadonlyMap<string, string>;
  /** Queued requests may reach the same cell with different expression orders. */
  readonly sourcesByRun: ReadonlyMap<number, RunSources>;
  /** Only successful bodies establish retained inputs. Queued bodies overlay them while they wait. */
  readonly lastRunSignatureByCell: ReadonlyMap<string, string>;
  readonly signaturesByRun: ReadonlyMap<
    number,
    {readonly byCell: ReadonlyMap<string, string>; readonly queued: ReadonlySet<string>}
  >;
  /** Completion is independent of the source manifest retained for held cells. */
  readonly pendingRunId: number | undefined;
  /** An error thrown outside any cell's run, as by a timer. */
  readonly uncaught: string | undefined;
  /**
   * Each control's value a reader sent that no run has drawn yet, by `controlKey`. A run that started
   * before the move draws the control at its old value, which the sent one stays over until a run
   * draws it, so a field being typed in never jumps back.
   */
  readonly sent: ReadonlyMap<string, ControlValue>;
  /**
   * The `sent` moves made while no ready runtime could take them, by `controlKey`, which the page sends
   * once the cell's next run has made its controls.
   */
  readonly unsent: ReadonlySet<string>;
  /** Whether the runtime has said it's ready, or has stayed silent past its load time. */
  readonly load: RuntimeLoad;
};

/**
 * The controls a cell drew before a run: its live snapshots, and the descriptors it showed. A recorded
 * page's are the record's, with no live snapshot behind them.
 */
type PreviousControls = {
  readonly state: readonly ControlSnapshot[];
  readonly drawn: readonly ControlDescriptor[];
};

/*
 * Constants.
 */

export const IDLE_RUN: CellRun = {
  status: 'idle',
  startedAtMs: undefined,
  loadingRunId: undefined,
  loading: undefined,
  completedRevision: 0,
  hasRecordedResult: false,
  resultInputs: undefined,
  outdated: undefined,
  runningOutdated: undefined,
  durationMs: undefined,
  exports: [],
  leakedGlobals: [],
  error: undefined,
  blockedBy: undefined,
  waitingForFile: undefined,
  waitingOn: undefined,
  textSource: undefined,
  text: undefined,
  logs: [],
  omittedLogs: 0,
  controls: [],
  controlState: [],
  legend: [],
  readout: undefined,
  caption: undefined,
  display: undefined,
  sizing: undefined,
  viewImage: undefined,
  packageCost: undefined,
  picks: {rowIds: [], revision: 0, dropped: 0},
  stop: 'none',
  next: undefined,
  viewIdentity: 0
};

export const NO_RUN: NotebookRun = {
  cells: new Map(),
  preparing: new Map(),
  resultSources: new Map(),
  resultInputsByRun: new Map(),
  spellingByModule: new Map(),
  sourcesByRun: new Map(),
  lastRunSignatureByCell: new Map(),
  signaturesByRun: new Map(),
  pendingRunId: undefined,
  uncaught: undefined,
  sent: new Map(),
  unsent: new Set(),
  load: 'loading'
};

const FRESH_NEXT = {logs: [], omittedLogs: 0, legend: [], readout: undefined, caption: undefined};

/*
 * Helpers.
 */

/** The run with the runtime's latest load state, the same object when it hasn't changed. */
export function applyRuntimeLoad(run: NotebookRun, load: RuntimeLoad): NotebookRun {
  return run.load === load ? run : {...run, load};
}

/** The host's admitted ownership, not completion order, determines which checked manifests survive. */
export function retainRunSources(run: NotebookRun, retainedRunIds: ReadonlySet<number>): NotebookRun {
  const sourcesByRun = retainRunManifests(run.sourcesByRun, retainedRunIds);
  const signaturesByRun = retainRunManifests(run.signaturesByRun, retainedRunIds);
  const resultInputsByRun = retainRunManifests(run.resultInputsByRun, retainedRunIds);
  return sourcesByRun === run.sourcesByRun &&
    signaturesByRun === run.signaturesByRun &&
    resultInputsByRun === run.resultInputsByRun
    ? run
    : {...run, sourcesByRun, signaturesByRun, resultInputsByRun};
}

/** Pending bodies satisfy later requests' unchanged inputs without executing those inputs twice. */
export function readPlannedSignatures(run: NotebookRun): ReadonlyMap<string, string> {
  let planned: Map<string, string> | undefined;
  for (const signatures of run.signaturesByRun.values()) {
    for (const name of signatures.queued) {
      const signature = signatures.byCell.get(name);
      if (signature !== undefined) {
        (planned ??= new Map(run.lastRunSignatureByCell)).set(name, signature);
      }
    }
  }
  return planned ?? run.lastRunSignatureByCell;
}

/**
 * Whether a cell has a request awaiting admission or execution. An admitted running cell is no
 * longer queued unless a newer press is still being checked.
 */
export function readCellTurn(run: NotebookRun, cellName: string): CellTurn {
  for (const names of run.preparing.values()) {
    if (names.has(cellName)) {
      return 'requested';
    }
  }
  if (run.cells.get(cellName)?.status === 'running') {
    return 'not queued';
  }
  for (const signatures of run.signaturesByRun.values()) {
    if (signatures.queued.has(cellName)) {
      return 'queued';
    }
  }
  return 'not queued';
}

/** `run` with each cell that sits out for another's errors waiting on it, its last output kept. */
export function holdForErrors(run: NotebookRun, waitingOnByCell: ReadonlyMap<string, string>): NotebookRun {
  return [...waitingOnByCell].reduce(
    (held, [cellName, waitingOn]) => updateCell(held, cellName, cell => ({...cell, waitingOn})),
    run
  );
}

/** An unfinished visit shows a recoverable failure until the author chooses to run that cell. */
export function holdUnfinishedCells(
  run: NotebookRun,
  names: readonly string[],
  cause: 'unfinished' | 'frame-lost' = 'unfinished'
): NotebookRun {
  return names.reduce(
    (held, name) =>
      updateCell(held, name, cell => ({
        ...cell,
        status: cause === 'unfinished' ? 'failed' : 'idle',
        startedAtMs: undefined,
        loadingRunId: undefined,
        loading: undefined,
        error: cause === 'unfinished' ? FROZEN_NOTICE : LOST_NOTICE,
        waitingOn: undefined,
        next: undefined,
        stop: 'none'
      })),
    run
  );
}

/**
 * `run` after `message`. A cell keeps everything it shows while it runs again, so a quick rerun never
 * blanks its output, and each run's log and page text replace the last run's once it ends.
 * @sideEffect Reads the monotonic clock when a cell execution starts.
 */
export function applyRuntimeMessage(run: NotebookRun, message: RuntimeMessage): NotebookRun {
  const pageText = readPageText(message);
  if (pageText !== undefined) {
    return updateCell(run, pageText.name, cell => setPageText(cell, pageText.text));
  }
  run = applySignatureResult(run, message);
  switch (message.type) {
    case 'cell-started':
      return updateCell(run, message.name, cell => ({
        ...cell,
        status: 'running',
        startedAtMs: performance.now(),
        loadingRunId: message.runId,
        loading: undefined,
        runningOutdated: readRunningOutdated(run, message.runId, message.name, cell),
        stop: 'none',
        waitingOn: undefined,
        textSource: readRequestTextSource(run, message, cell),
        next: FRESH_NEXT
      }));
    case 'cell-loading':
      return applyRunLoading(run, message);
    case 'cell-finished': {
      const previous = readPreviousControls(run, message.name);
      return drawSentControls(
        updateCell(run, message.name, cell =>
          completeResultInputs(run, message.runId, message.name, {
            ...settleNext(cell),
            status: 'finished',
            startedAtMs: undefined,
            loadingRunId: undefined,
            loading: undefined,
            completedRevision: cell.completedRevision + 1,
            hasRecordedResult: false,
            durationMs: message.durationMs,
            exports: message.exports,
            leakedGlobals: [],
            error: undefined,
            blockedBy: undefined,
            waitingForFile: undefined,
            controls: message.controls,
            controlState: keepLiveRecoveryState(
              cell.controlState,
              message.controlState ?? [],
              message.controls
            ),
            display: message.display
          })
        ),
        message.name,
        previous
      );
    }
    case 'cell-failed': {
      const previous = readPreviousControls(run, message.name);
      const failed = updateCell(run, message.name, cell => ({
        ...settleNext(cell),
        status: 'failed',
        startedAtMs: undefined,
        loadingRunId: undefined,
        loading: undefined,
        stop: cell.stop === 'asked' ? 'stopped' : 'none',
        durationMs: message.durationMs,
        leakedGlobals: [],
        error: message.error,
        blockedBy: undefined,
        waitingForFile: message.waitingForFile,
        controls: message.controls ?? cell.controls,
        controlState:
          message.controlState === undefined
            ? cell.controlState
            : keepLiveRecoveryState(
                cell.controlState,
                message.controlState,
                message.controls ?? cell.controls
              )
      }));
      if (message.controls === undefined) {
        return failed;
      }
      return drawSentControls(failed, message.name, previous);
    }
    case 'cell-skipped':
      // The runtime keeps a table's picks while its cell can't run, so they hold here too.
      return updateCell(run, message.name, cell => ({
        ...cell,
        next: undefined,
        status: 'skipped',
        controls: [],
        startedAtMs: undefined,
        loadingRunId: undefined,
        loading: undefined,
        error: undefined,
        waitingOn: undefined,
        stop: 'none',
        blockedBy: readBlocker(run, message.blockedBy),
        waitingForFile: message.waitingForFile,
        textSource: readRequestTextSource(run, message, cell)
      }));
    case 'cell-text':
      return updateCell(run, message.name, cell => {
        if (cell.textSource === undefined) {
          throw new Error('Text output arrived before its checked source was prepared.');
        }
        return {...cell, text: {...cell.textSource, values: message.values}};
      });
    case 'cell-leaked-globals':
      return updateCell(run, message.name, cell => ({...cell, leakedGlobals: message.names}));
    case 'cell-log':
      return updateCell(run, message.name, cell => appendLog(cell, message.entries, message.omitted));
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
    case 'cell-package-cost':
      return updateCell(run, message.name, cell => ({
        ...cell,
        packageCost: {packages: message.packages, bytes: message.bytes}
      }));
    case 'uncaught':
      return message.cause === 'unreadable-host-message'
        ? rejectPendingRun(run, message.error)
        : {...run, uncaught: message.error};
    default:
      return run;
  }
}

function applyRunLoading(
  run: NotebookRun,
  message: Extract<RuntimeMessage, {readonly type: 'cell-loading'}>
): NotebookRun {
  const cell = run.cells.get(message.name);
  if (cell?.status !== 'running' || cell.stop !== 'none' || cell.loadingRunId !== message.runId) {
    return run;
  }
  return updateCell(run, message.name, current =>
    message.loading.phase === 'executing'
      ? {...current, loadingRunId: undefined, loading: undefined}
      : {...current, loading: createRunLoading(message.loading)}
  );
}

/** `run` with the reader's Stop of a cell's run under way, which its failure then reports. */
export function askToStop(run: NotebookRun, cellName: string): NotebookRun {
  return updateCell(run, cellName, cell =>
    cell.status === 'running' ? {...cell, stop: 'asked', loadingRunId: undefined, loading: undefined} : cell
  );
}

/** The cells whose controls a reader moved while no ready runtime could take the move. */
export function listUnsentMoveCells(run: NotebookRun): ReadonlySet<string> {
  return new Set([...run.unsent].map(readKeyCell));
}

/** `run` with the cell's move on `controlId` kept for the next runtime that can take it. */
export function holdUnsentMove(run: NotebookRun, cellName: string, controlId: number): NotebookRun {
  return {...run, unsent: new Set(run.unsent).add(controlKey(cellName, controlId))};
}

/**
 * The reader's moves that the run `message` reports kept, and that its runtime never took: one on a
 * recorded control, made before the runtime had the control, or one made while no ready runtime could
 * take it. The page sends them now. `drawSentControls` decides which survive, so a move is either sent
 * here or no longer drawn.
 */
export function listMovesToSend(
  before: NotebookRun,
  after: NotebookRun,
  message: RuntimeMessage
): readonly {readonly cellName: string; readonly controlId: number; readonly value: ControlValue}[] {
  const isLiveControls =
    message.type === 'cell-finished' || (message.type === 'cell-failed' && message.controls !== undefined);
  if (!isLiveControls) {
    return [];
  }
  const cellName = message.name;
  const previous = readPreviousControls(before, cellName);
  const cell = after.cells.get(cellName);
  return (cell?.controls ?? []).flatMap(control => {
    const key = controlKey(cellName, control.id);
    const value = after.sent.get(key);
    const snapshot = cell?.controlState.find(candidate => candidate.id === control.id);
    const isUntaken = before.unsent.has(key) || checkIsRecordedControl(previous, control, snapshot);
    if (value === undefined || control.kind === 'file' || !isUntaken) {
      return [];
    }
    return [{cellName, controlId: control.id, value}];
  });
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
  if (typeof value === 'object' && 'files' in value) {
    const control = run.cells.get(cellName)?.controls.find(candidate => candidate.id === controlId);
    if (control?.kind !== 'file' || value.key !== control.key || value.revision <= control.revision) {
      return run;
    }
  }
  const sent = new Map(run.sent).set(controlKey(cellName, controlId), value);
  return setControlValue({...run, sent}, cellName, controlId, value);
}

/** A successful body owns its captured inputs. A later edit remains out of date. */
/** The run's own checked inputs, read against the current sources, as its completion will read them. */
function readRunningOutdated(
  run: NotebookRun,
  runId: number,
  name: string,
  cell: CellRun
): CellRun['outdated'] {
  const inputs = run.resultInputsByRun.get(runId) ?? cell.resultInputs;
  return inputs?.describeChanged(name, inputs, run.resultSources);
}

function completeResultInputs(run: NotebookRun, runId: number, name: string, cell: CellRun): CellRun {
  const resultInputs = run.resultInputsByRun.get(runId) ?? cell.resultInputs;
  if (resultInputs === undefined) {
    return cell;
  }
  return {
    ...cell,
    resultInputs,
    outdated: resultInputs.describeChanged(name, resultInputs, run.resultSources)
  };
}

/** A body's positional reads can differ from the live fields after export-identity rebinding. */
function keepLiveRecoveryState(
  previous: readonly ControlSnapshot[],
  received: readonly ControlSnapshot[],
  controls: readonly ControlDescriptor[]
): readonly ControlSnapshot[] {
  if (!controls.some(control => control.kind === 'file')) {
    return received;
  }
  const fields = new Map<number | string, ControlDescriptor>();
  for (const control of controls) {
    fields.set(control.id, control);
    if (control.kind === 'file') {
      fields.set(control.key, control);
    }
  }
  const choices = new Map<string, FileChoice>();
  rememberFileChoices(choices, previous, fields);
  rememberFileChoices(choices, received, fields);
  return received.map(snapshot => {
    if (snapshot.kind !== 'file') {
      return snapshot;
    }
    const control = fields.get(snapshot.id);
    if (control?.kind !== 'file') {
      throw new Error('A file recovery snapshot has no live field.');
    }
    const known = choices.get(control.key);
    if (control.value.length === 0 && (known === undefined || known.revision <= control.revision)) {
      const value: FileChoice = {key: control.key, revision: control.revision, files: []};
      return {...snapshot, value};
    }
    if (known === undefined || known.revision < control.revision) {
      throw new Error('The live file choice is missing its recovery bytes.');
    }
    return {...snapshot, value: known};
  });
}

/** @sideEffect Retains the newest choice per key in `choices`. */
function rememberFileChoices(
  choices: Map<string, FileChoice>,
  snapshots: readonly ControlSnapshot[],
  fields: ReadonlyMap<number | string, ControlDescriptor>
): void {
  for (const snapshot of snapshots) {
    const value = readCompatibleFileChoice(snapshot, fields);
    if (value === undefined) {
      continue;
    }
    const previous = choices.get(value.key);
    if (previous === undefined || value.revision > previous.revision) {
      choices.set(value.key, value);
    }
  }
}

function readCompatibleFileChoice(
  snapshot: ControlSnapshot,
  fields: ReadonlyMap<number | string, ControlDescriptor>
): FileChoice | undefined {
  if (snapshot.kind !== 'file') {
    return undefined;
  }
  const value = snapshot.value;
  if (typeof value !== 'object' || !('files' in value)) {
    throw new Error('A file recovery snapshot is missing its chosen files.');
  }
  const control = fields.get(value.key);
  return control?.kind === 'file' && checkIsControlValue(control, value) ? value : undefined;
}

function readRequestTextSource(
  run: NotebookRun,
  message: Extract<RuntimeMessage, {type: 'cell-started' | 'cell-skipped'}>,
  cell: CellRun
): CellRun['textSource'] {
  const sources = run.sourcesByRun.get(message.runId);
  return sources === undefined ? cell.textSource : sources.get(message.name);
}

function applySignatureResult(run: NotebookRun, message: RuntimeMessage): NotebookRun {
  if (run.signaturesByRun.size === 0 && run.lastRunSignatureByCell.size === 0) {
    return run;
  }
  switch (message.type) {
    case 'cell-finished':
    case 'cell-failed':
    case 'cell-skipped':
      return finishCellSignature(run, message);
    default:
      return run;
  }
}

function finishCellSignature(
  run: NotebookRun,
  message: Extract<RuntimeMessage, {readonly type: 'cell-finished' | 'cell-failed' | 'cell-skipped'}>
): NotebookRun {
  const signatures = run.signaturesByRun.get(message.runId);
  const signature = message.type === 'cell-finished' ? signatures?.byCell.get(message.name) : undefined;
  const lastRunSignatureByCell = new Map(run.lastRunSignatureByCell);
  if (signature === undefined) {
    lastRunSignatureByCell.delete(message.name);
  } else {
    lastRunSignatureByCell.set(message.name, signature);
  }
  return {
    ...run,
    lastRunSignatureByCell,
    signaturesByRun: clearQueuedSignature(run.signaturesByRun, message.runId, message.name)
  };
}

function clearQueuedSignature(
  manifests: NotebookRun['signaturesByRun'],
  runId: number,
  name: string
): NotebookRun['signaturesByRun'] {
  const signatures = manifests.get(runId);
  if (signatures === undefined || !signatures.queued.has(name)) {
    return manifests;
  }
  const queued = new Set(signatures.queued);
  queued.delete(name);
  return new Map(manifests).set(runId, {...signatures, queued});
}

function finishRunSources(run: NotebookRun, runId: number): NotebookRun {
  const completed = run.signaturesByRun.get(runId);
  const signaturesByRun =
    completed === undefined || completed.queued.size === 0
      ? run.signaturesByRun
      : new Map(run.signaturesByRun).set(runId, {...completed, queued: new Set<string>()});
  const pendingRunId = run.pendingRunId === runId ? undefined : run.pendingRunId;
  return pendingRunId === run.pendingRunId && signaturesByRun === run.signaturesByRun
    ? run
    : {...run, pendingRunId, signaturesByRun};
}

function retainRunManifests<Value>(
  manifests: ReadonlyMap<number, Value>,
  retainedRunIds: ReadonlySet<number>
): ReadonlyMap<number, Value> {
  let retained: Map<number, Value> | undefined;
  for (const runId of manifests.keys()) {
    if (!retainedRunIds.has(runId)) {
      retained ??= new Map(manifests);
      retained.delete(runId);
    }
  }
  return retained ?? manifests;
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
function drawSentControls(run: NotebookRun, cellName: string, previous: PreviousControls): NotebookRun {
  const cell = run.cells.get(cellName);
  if (cell === undefined) {
    return run;
  }
  const sent = new Map(run.sent);
  rebindSentFiles(sent, cellName, previous.state, cell.controls);
  dropSentForGoneControls(sent, cellName, cell.controls);
  const controls = cell.controls.map(control => {
    const key = controlKey(cellName, control.id);
    const value = sent.get(key);
    if (value === undefined) {
      return control;
    }
    const before = findPreviousControl(previous.state, control);
    const snapshot = cell.controlState.find(candidate => candidate.id === control.id);
    if (checkIsRecordedControl(previous, control, snapshot)) {
      return drawEarlyMove(control, value, sent, key);
    }
    if (!checkIsSameControl(before, snapshot)) {
      sent.delete(key);
      return control;
    }
    if (control.kind === 'file') {
      return drawSentFile(control, value, sent, key);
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
  // The run made the cell's controls, so `listMovesToSend` has read which moves it never took.
  const unsent = new Set([...run.unsent].filter(key => readKeyCell(key) !== cellName));
  return updateCell({...run, sent, unsent}, cellName, () => ({...cell, controls, controlState}));
}

function readKeyCell(key: string): string {
  return key.slice(0, key.lastIndexOf('#'));
}

function readPreviousControls(run: NotebookRun, cellName: string): PreviousControls {
  const cell = run.cells.get(cellName);
  return {state: cell?.controlState ?? [], drawn: cell?.controls ?? []};
}

/**
 * Whether `control` is one a record drew before the cell's first live run: no live snapshot stood
 * behind the cell's controls, and the record drew this control at its id, of the same kind and name. A
 * control without a label of its own is named by its export, as a run describes it, so two unlabelled
 * controls that swap places are two other controls.
 */
function checkIsRecordedControl(
  previous: PreviousControls,
  control: ControlDescriptor,
  snapshot: ControlSnapshot | undefined
): boolean {
  if (previous.state.length > 0 || control.kind === 'file') {
    return false;
  }
  const drawn = previous.drawn.find(candidate => candidate.id === control.id);
  const name = snapshot === undefined ? control.label : (snapshot.label ?? snapshot.exportName);
  return drawn?.kind === control.kind && drawn.label === name;
}

/**
 * A reader's move on a recorded control, which the page sends once the live run has made the control.
 * The control shows it from the start, so it never flips back. One the live control can't take is
 * dropped, and the control shows its own value. A run that drew the move acknowledges it. Recorded
 * chart bindings belong to the recording, so a retained pick takes its first live binding.
 * @sideEffect Drops a refused or acknowledged move from `sent`.
 */
function drawEarlyMove(
  control: ControlDescriptor,
  value: ControlValue,
  sent: Map<string, ControlValue>,
  key: string
): ControlDescriptor {
  const move =
    control.kind === 'chartPick' && typeof value === 'object' && 'pick' in value
      ? {...value, bindingId: control.bindingId}
      : value;
  if (!checkIsControlValue(control, move)) {
    sent.delete(key);
    return control;
  }
  if (move !== value) {
    sent.set(key, move);
  }
  const drawn = applyControlValue(control, move);
  if (JSON.stringify(drawn) === JSON.stringify(control)) {
    sent.delete(key);
  }
  return drawn;
}

/** @sideEffect Drops from `sent` each of the cell's moves on a control its run no longer makes. */
function dropSentForGoneControls(
  sent: Map<string, ControlValue>,
  cellName: string,
  controls: readonly ControlDescriptor[]
): void {
  const kept = new Set(controls.map(control => controlKey(cellName, control.id)));
  for (const key of sent.keys()) {
    if (readKeyCell(key) === cellName && !kept.has(key)) {
      sent.delete(key);
    }
  }
}

/** @sideEffect Removes rejected or actually acknowledged file moves from `sent`. */
function drawSentFile(
  control: Extract<ControlDescriptor, {kind: 'file'}>,
  value: ControlValue,
  sent: Map<string, ControlValue>,
  key: string
): ControlDescriptor {
  if (checkIsFileChoice(value) && checkIsControlValue(control, value) && value.revision > control.revision) {
    return applyControlValue(control, value);
  }
  sent.delete(key);
  return control;
}

/** @sideEffect Moves pending file choices with their opaque field identity after a declaration reorder. */
function rebindSentFiles(
  sent: Map<string, ControlValue>,
  cellName: string,
  previous: readonly ControlSnapshot[],
  controls: readonly ControlDescriptor[]
): void {
  const files = new Map<string, ControlValue>();
  for (const snapshot of previous) {
    const key = controlKey(cellName, snapshot.id);
    const value = sent.get(key);
    if (snapshot.kind === 'file' && typeof value === 'object' && 'files' in value) {
      files.set(value.key, value);
      sent.delete(key);
    }
  }
  for (const control of controls) {
    if (control.kind !== 'file') {
      continue;
    }
    const value = files.get(control.key);
    if (value !== undefined) {
      sent.set(controlKey(cellName, control.id), value);
    }
  }
}

function findPreviousControl(
  previous: readonly ControlSnapshot[],
  control: ControlDescriptor
): ControlSnapshot | undefined {
  if (control.kind === 'file') {
    return previous.find(
      snapshot =>
        snapshot.kind === 'file' &&
        typeof snapshot.value === 'object' &&
        'files' in snapshot.value &&
        snapshot.value.key === control.key
    );
  }
  return previous.find(snapshot => snapshot.id === control.id);
}

function checkIsSameControl(
  before: ControlSnapshot | undefined,
  after: ControlSnapshot | undefined
): boolean {
  if (before === undefined || after === undefined) {
    return before === after;
  }
  if (before.kind === 'file' && after.kind === 'file') {
    return (
      checkIsFileChoice(before.value) &&
      checkIsFileChoice(after.value) &&
      before.value.key === after.value.key
    );
  }
  return before.kind === after.kind && before.label === after.label && before.exportName === after.exportName;
}

function checkIsFileChoice(value: ControlValue) {
  return typeof value === 'object' && 'files' in value;
}

/** A partial play/pause move keeps the clock's elapsed time unless the reader explicitly resets it. */
function setSnapshotValue(snapshot: ControlSnapshot, value: ControlValue): ControlSnapshot {
  if (
    snapshot.kind === 'play' &&
    typeof snapshot.value === 'object' &&
    !Array.isArray(snapshot.value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    'isPlaying' in value &&
    'isPlaying' in snapshot.value
  ) {
    return {...snapshot, value: {...snapshot.value, ...value}};
  }
  return {...snapshot, value};
}

function controlKey(cellName: string, controlId: number): string {
  return `${cellName}#${controlId}`;
}

/** The page text a message sets, and its cell, or none for any other message. */
function readPageText(
  message: RuntimeMessage
): {readonly name: string; readonly text: Partial<PageText>} | undefined {
  switch (message.type) {
    case 'cell-legend':
      return {name: message.name, text: {legend: message.entries}};
    case 'cell-readout':
      return {name: message.name, text: {readout: message.text}};
    case 'cell-caption':
      return {name: message.name, text: {caption: message.text}};
    default:
      return undefined;
  }
}

/** Page text a run sets while it's under way waits in `next`, and after it ends shows at once. */
function setPageText(cell: CellRun, text: Partial<PageText>): CellRun {
  return cell.next === undefined ? {...cell, ...text} : {...cell, next: {...cell.next, ...text}};
}

/** The run under way's log and page text, in the last run's place. */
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

/**
 * An imported module a skip waited on is named by its author's spelling. When that module was itself
 * skipped, as a notebook's entry is when one of its cells fails, the skip names the cell that failed,
 * which its own skip already recorded.
 */
function readBlocker(run: NotebookRun, blockedBy: string | undefined): string | undefined {
  const spelling = blockedBy === undefined ? undefined : run.spellingByModule.get(blockedBy);
  if (blockedBy === undefined || spelling === undefined) {
    return blockedBy;
  }
  const blocker = run.cells.get(blockedBy);
  return blocker?.status === 'skipped' && blocker.blockedBy !== undefined ? blocker.blockedBy : spelling;
}

function updateCell(run: NotebookRun, cellName: string, update: (cell: CellRun) => CellRun): NotebookRun {
  const cells = new Map(run.cells);
  cells.set(cellName, update(run.cells.get(cellName) ?? IDLE_RUN));
  return {...run, cells};
}

/** The notebook notice owns the error, while each pending cell keeps its previous output as failed. */
function rejectPendingRun(run: NotebookRun, error: string): NotebookRun {
  const pendingSources = run.pendingRunId === undefined ? undefined : run.sourcesByRun.get(run.pendingRunId);
  const names = new Set([
    ...[...run.preparing.values()].flatMap(preparing => [...preparing]),
    ...[...run.signaturesByRun.values()].flatMap(signatures => [...signatures.queued]),
    ...[...run.cells]
      .filter(
        ([name, cell]) =>
          cell.status === 'running' ||
          (cell.hasRecordedResult && (cell.outdated !== undefined || pendingSources?.has(name) === true))
      )
      .map(([name]) => name)
  ]);
  const cells = new Map(run.cells);
  for (const name of names) {
    cells.set(name, {
      ...(cells.get(name) ?? IDLE_RUN),
      status: 'failed',
      startedAtMs: undefined,
      next: undefined,
      error: undefined,
      waitingOn: undefined,
      waitingForFile: undefined,
      blockedBy: undefined,
      stop: 'none'
    });
  }
  return {
    ...run,
    cells,
    uncaught: error,
    preparing: NO_RUN.preparing,
    signaturesByRun: NO_RUN.signaturesByRun,
    pendingRunId: undefined
  };
}
