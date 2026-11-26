/*
 * What a screen reader hears of a notebook's runs: the one place run outcomes are spoken, each naming
 * the cell it is about. A run someone pressed for ends in one summary, a run an edit or a control's move
 * set off speaks only of a cell that failed, and the run a page starts as it opens says nothing. The
 * cells' status lines and error text show these outcomes without speaking them.
 */

import type {RuntimeMessage} from '@typerionlabs/runtime';
import {announce} from '@typerionlabs/ui';

import type {CellRun, NotebookRun} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Types.
 */

/**
 * How much of a run is spoken: a cell's summary, a batch's count, only its failures, the opening's
 * failures as one sentence, or nothing.
 */
export type RunSpeech = 'summary' | 'batch' | 'failures' | 'opening' | 'silent';

/** Each cell's last outcome in one run, so a cell that reports twice counts once. */
type RunTally = {
  speech: RunSpeech;
  /** Whether a newer run took its place, so nothing it reports is spoken, whatever happens after. */
  isSuperseded: boolean;
  /** The opening run's wait for the page to go quiet once it ends, which each cell settling restarts. */
  quiet: ReturnType<typeof setTimeout> | undefined;
  readonly ran: Map<string, CellRun>;
  readonly failed: Set<string>;
  readonly skipped: Set<string>;
};

export type RunAnnouncer = {
  /**
   * Counts the run `runId` for the speech it gets, of the notebook's `cellNames`. Anything else a run
   * reports, as an imported notebook's cell, isn't spoken.
   * @sideEffect Silences the runs still under way.
   */
  readonly expect: (run: {
    readonly runId: number;
    readonly speech: RunSpeech;
    readonly cellNames: ReadonlySet<string>;
  }) => void;
  /**
   * Forgets the failures spoken for `cellNames`, as when a cell is renamed or deleted, so a cell that
   * takes one of their names is heard when it fails.
   * @sideEffect Updates the spoken failures.
   */
  readonly forget: (cellNames: readonly string[]) => void;
  /**
   * Notes that someone moved a control or picked rows, so the reruns it sets off, which nobody
   * announces, speak their failures. Until then, such a rerun, as a page reaching a cell late, says
   * nothing.
   * @sideEffect Lets unannounced reruns speak their failures.
   */
  readonly noteAct: () => void;
  /**
   * Lets every run under way go unspoken, as when the page's runtime goes away, so nothing is said
   * after the page is gone.
   * @sideEffect Cancels the opening's wait and silences the runs under way.
   */
  readonly silence: () => void;
};

type CellOutcome = Extract<RuntimeMessage, {readonly type: 'cell-finished' | 'cell-failed' | 'cell-skipped'}>;

type AnnouncerState = {
  readonly tallies: Map<number, RunTally>;
  /**
   * The cells whose failure was spoken, which a failure-only run doesn't speak again until they run
   * clean.
   */
  readonly spokenFailures: Set<string>;
  cellNames: ReadonlySet<string>;
  /** What a rerun nobody announced speaks: nothing until someone acts, then its failures. */
  unannounced: RunSpeech;
};

/*
 * Constants.
 */

/** How many failed cells a summary names before it counts the rest. */
const NAMED_FAILURES = 3;

/** Longer results are counted, so a console dump never monopolizes the reader's speech. */
const SHORT_RESULT_LENGTH = 120;

/**
 * How long a page goes without a cell settling, after its first run ends, before its opening is over. A
 * reader page runs the cells on screen as it reaches them, just after that run, and those count as its
 * opening. A cell it reaches later, as the reader scrolls, doesn't.
 */
export const OPENING_QUIET_MS = 1000;

/** One announcer for each run store, as the page whose runs it holds has one voice for them. */
const ANNOUNCERS = new WeakMap<RunStore, RunAnnouncer>();

/**
 * The announcer of the runs on `runs`, speaking through `speak`, made the first time a page asks.
 * @sideEffect Makes the announcer, which follows the reports of `runs`, on the first call.
 */
export function readRunAnnouncer(runs: RunStore, speak: (message: string) => void = announce): RunAnnouncer {
  const known = ANNOUNCERS.get(runs);
  if (known !== undefined) {
    return known;
  }
  const announcer = createRunAnnouncer(runs, speak);
  ANNOUNCERS.set(runs, announcer);
  return announcer;
}

/*
 * Helpers.
 */

/**
 * Counts each run's cells as they settle, and speaks through `speak`. A rerun nobody said to expect, as
 * a control's move sets off, speaks only of failures once someone has acted. A newer run silences the
 * runs it supersedes, so nothing stale is spoken.
 * @sideEffect Follows the reports of `runs` for as long as the store lives.
 */
function createRunAnnouncer(runs: RunStore, speak: (message: string) => void): RunAnnouncer {
  const state: AnnouncerState = {
    tallies: new Map(),
    spokenFailures: new Set(),
    cellNames: new Set(),
    unannounced: 'silent'
  };
  runs.subscribeRuntimeMessages(report => hear(state, report.message, runs.read(), speak));
  return {
    expect: run => {
      for (const tally of state.tallies.values()) {
        tally.isSuperseded = true;
        clearTimeout(tally.quiet);
      }
      state.cellNames = run.cellNames;
      state.tallies.set(run.runId, createTally(run.speech));
    },
    forget: cellNames => {
      for (const cellName of cellNames) {
        state.spokenFailures.delete(cellName);
      }
    },
    silence: () => {
      for (const tally of state.tallies.values()) {
        tally.isSuperseded = true;
        clearTimeout(tally.quiet);
      }
    },
    noteAct: () => {
      // An act ends the page's opening, so what it sets off is the reader's, not the page's.
      for (const [runId, tally] of state.tallies) {
        if (tally.quiet !== undefined) {
          clearTimeout(tally.quiet);
          endRun(state, runId, speak);
        }
      }
      state.unannounced = 'failures';
      for (const tally of state.tallies.values()) {
        if (tally.speech === 'silent' && !tally.isSuperseded) {
          tally.speech = 'failures';
        }
      }
    }
  };
}

/** @sideEffect Counts `message`, and speaks what it settles. `run` is the run state it led to. */
function hear(
  state: AnnouncerState,
  message: RuntimeMessage,
  run: NotebookRun,
  speak: (message: string) => void
): void {
  if (message.type === 'run-finished') {
    finishRun(state, message.runId, speak);
    return;
  }
  // A cell the page reached in its opening keeps the opening open until it settles.
  const opening =
    message.type === 'cell-started' && state.cellNames.has(message.name)
      ? state.tallies.get(message.runId)
      : undefined;
  if (opening?.quiet !== undefined) {
    clearTimeout(opening.quiet);
  }
  if (checkIsCellOutcome(message) && state.cellNames.has(message.name)) {
    countCell(state, message, run, speak);
  }
}

/** @sideEffect Ends a run as it finishes, or, for the opening run, once the page goes quiet. */
function finishRun(state: AnnouncerState, runId: number, speak: (message: string) => void): void {
  const opening = state.tallies.get(runId);
  if (opening?.speech === 'opening' && !opening.isSuperseded) {
    awaitQuiet(state, runId, opening, speak);
    return;
  }
  endRun(state, runId, speak);
}

/** @sideEffect Ends the opening once the page has gone quiet, waiting again for each cell that settles. */
function awaitQuiet(
  state: AnnouncerState,
  runId: number,
  tally: RunTally,
  speak: (message: string) => void
): void {
  clearTimeout(tally.quiet);
  tally.quiet = setTimeout(() => endRun(state, runId, speak), OPENING_QUIET_MS);
}

/** @sideEffect Speaks what a run says as it ends, and forgets the run. */
function endRun(state: AnnouncerState, runId: number, speak: (message: string) => void): void {
  const tally = state.tallies.get(runId);
  state.tallies.delete(runId);
  if (tally === undefined || tally.isSuperseded) {
    return;
  }
  const summary = describeEnd(tally);
  if (summary === undefined) {
    return;
  }
  for (const cellName of tally.failed) {
    state.spokenFailures.add(cellName);
  }
  speak(summary);
}

/** @sideEffect Counts a cell's last outcome in its run, and speaks a failure a failure-only run hears. */
function countCell(
  state: AnnouncerState,
  message: CellOutcome,
  run: NotebookRun,
  speak: (message: string) => void
): void {
  const tally = readTally(state, message.runId);
  if (tally.quiet !== undefined) {
    awaitQuiet(state, message.runId, tally, speak);
  }
  const {name} = message;
  forgetOutcome(tally, name);
  if (message.type === 'cell-skipped') {
    tally.skipped.add(name);
    return;
  }
  // A run the reader stopped says so in its own status, so the run's speech leaves it out.
  if (message.type === 'cell-failed' && run.cells.get(name)?.stop === 'stopped') {
    return;
  }
  const cell = run.cells.get(name);
  if (cell !== undefined) {
    tally.ran.set(name, cell);
  }
  if (message.type === 'cell-finished') {
    state.spokenFailures.delete(name);
    return;
  }
  tally.failed.add(name);
  speakFailure(state, tally, name, speak);
}

/** @sideEffect Starts a tally for a run nobody announced. */
function readTally(state: AnnouncerState, runId: number): RunTally {
  const tally = state.tallies.get(runId) ?? createTally(state.unannounced);
  state.tallies.set(runId, tally);
  return tally;
}

/** @sideEffect Clears the cell's earlier outcome in `tally`, so its last one counts. */
function forgetOutcome(tally: RunTally, cellName: string): void {
  tally.ran.delete(cellName);
  tally.failed.delete(cellName);
  tally.skipped.delete(cellName);
}

/** @sideEffect Speaks a failure a failure-only run hears, unless it was already spoken. */
function speakFailure(
  state: AnnouncerState,
  tally: RunTally,
  cellName: string,
  speak: (message: string) => void
): void {
  if (tally.speech !== 'failures' || tally.isSuperseded || state.spokenFailures.has(cellName)) {
    return;
  }
  state.spokenFailures.add(cellName);
  speak(describeFailure(cellName));
}

function checkIsCellOutcome(message: RuntimeMessage): message is CellOutcome {
  return (
    message.type === 'cell-finished' || message.type === 'cell-failed' || message.type === 'cell-skipped'
  );
}

function createTally(speech: RunSpeech): RunTally {
  return {
    speech,
    isSuperseded: false,
    quiet: undefined,
    ran: new Map(),
    failed: new Set(),
    skipped: new Set()
  };
}

/** What a run says as it ends: a pressed run its summary, the opening run its failures if any. */
function describeEnd(tally: RunTally): string | undefined {
  if (tally.speech === 'summary' || tally.speech === 'batch') {
    return describeRun(tally);
  }
  if (tally.speech !== 'opening' || tally.failed.size === 0) {
    return undefined;
  }
  const cells = tally.failed.size === 1 ? '1 cell' : `${tally.failed.size} cells`;
  return `${cells} failed: ${listNames([...tally.failed])}.`;
}

/** A pressed run names its lone cell's outcome, or counts the run and names its first failure. */
function describeRun({ran, failed, skipped, speech}: RunTally): string | undefined {
  const skippedText = describeSkipped(skipped.size, ran.size === 0 ? 'alone' : 'after');
  const [only] = ran.size === 1 ? ran : [];
  const ranText =
    only !== undefined && speech === 'summary'
      ? describeLoneCell(only, failed)
      : describeRanCells(ran.size, failed);
  const result =
    only !== undefined && speech === 'batch' && failed.size === 0
      ? describeLoneCell(only, failed)
      : undefined;
  const parts = [ranText, result, skippedText].filter(part => part !== undefined);
  return parts.length === 0 ? undefined : parts.join(' ');
}

function describeLoneCell([cellName, cell]: readonly [string, CellRun], failed: ReadonlySet<string>): string {
  if (failed.has(cellName)) {
    const firstLine = readShortResult(cell.error?.split(/\r?\n/, 1)[0] ?? '');
    return firstLine === undefined ? describeFailure(cellName) : `Cell ${cellName} failed: ${firstLine}`;
  }
  return `Cell ${cellName} ${describeCellResult(cell)}`;
}

function describeCellResult(cell: CellRun): string {
  if (cell.display?.kind === 'table') {
    const count = cell.display.rowCount;
    return `finished. ${count} ${count === 1 ? 'row' : 'rows'}.`;
  }
  return describeLogs(cell) ?? describeExports(cell.exports);
}

function describeLogs(cell: CellRun): string | undefined {
  const lines = cell.logs.length + cell.omittedLogs;
  if (lines === 1) {
    const text = readShortResult(cell.logs[0]?.text ?? '');
    if (text !== undefined) {
      return `finished: ${text}`;
    }
  }
  if (lines > 0) {
    return `finished. ${lines} console ${lines === 1 ? 'line' : 'lines'}.`;
  }
  return undefined;
}

function describeExports(exports: CellRun['exports']): string {
  const [only] = exports;
  if (exports.length === 1 && only !== undefined) {
    const text = readShortResult(`${only.name} = ${only.preview}`);
    if (text !== undefined) {
      return `finished: ${text}`;
    }
  }
  if (exports.length > 0) {
    return `finished. ${exports.length} ${exports.length === 1 ? 'export' : 'exports'}.`;
  }
  return 'ran.';
}

/** Counts only cells that reported an outcome, including failures. */
function describeRanCells(count: number, failed: ReadonlySet<string>): string | undefined {
  if (count === 0) {
    return undefined;
  }
  const cells = count === 1 ? '1 cell' : `${count} cells`;
  if (failed.size === 0) {
    return `${cells} ran, none failed.`;
  }
  return `${cells} ran, ${failed.size} failed. First failure: ${failed.values().next().value}.`;
}

function describeSkipped(count: number, place: 'alone' | 'after'): string | undefined {
  if (count === 0) {
    return undefined;
  }
  if (place === 'after') {
    return `${count} skipped.`;
  }
  return count === 1 ? '1 cell skipped.' : `${count} cells skipped.`;
}

function describeFailure(cellName: string): string {
  return `Cell ${cellName} failed.`;
}

function readShortResult(text: string): string | undefined {
  if (text.length > SHORT_RESULT_LENGTH) {
    return undefined;
  }
  const short = text.replace(/\s+/g, ' ').trim();
  return short === '' ? undefined : short;
}

/** `a`, `a and b`, `a, b and c`, or the first few and how many more. */
function listNames(names: readonly string[]): string {
  if (names.length > NAMED_FAILURES) {
    return `${names.slice(0, NAMED_FAILURES).join(', ')} and ${names.length - NAMED_FAILURES} more`;
  }
  return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
