import type {RuntimeMessage} from '@typerionlabs/runtime';
import {announce, clearAnnouncements} from '@typerionlabs/ui';

import type {CellRun, NotebookRun} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Types.
 */

export type RunSpeech = 'summary' | 'batch' | 'silent';

type RunTally = {
  readonly speech: Exclude<RunSpeech, 'silent'>;
  readonly cellName: string | undefined;
  readonly ran: Map<string, CellRun>;
  readonly failed: Set<string>;
  readonly skipped: Set<string>;
};

export type RunAnnouncer = {
  /** @sideEffect Replaces pending speech with the latest requested run. */
  readonly expect: (run: {
    readonly runId: number;
    readonly speech: RunSpeech;
    readonly cellNames: ReadonlySet<string>;
    readonly cellName?: string;
  }) => void;
  /** @sideEffect Forgets results of deleted or renamed cells. */
  readonly forget: (cellNames: readonly string[]) => void;
  /** @sideEffect Opens a brief window for readouts caused by an input change. */
  readonly noteAct: () => void;
  /** @sideEffect Cancels pending speech when the runtime or page goes away. */
  readonly silence: () => void;
};

type AnnouncerState = {
  readonly tallies: Map<number, RunTally>;
  cellNames: ReadonlySet<string>;
  actTimer: ReturnType<typeof setTimeout> | undefined;
  resultTimer: ReturnType<typeof setTimeout> | undefined;
  summaryTimer: ReturnType<typeof setTimeout> | undefined;
  readonly results: Map<string, string>;
  readonly readouts: Map<string, string>;
  readonly changedReadouts: Set<string>;
  readonly read: RunStore['read'];
  readonly spokenCells: Set<string>;
  input: Element | undefined;
};

/*
 * Constants.
 */

const SHORT_RESULT_LENGTH = 120;
const TRUNCATION = '…';

/** A clock ticking once a second never settles, while an input's resting readout does. */
const READOUT_QUIET_MS = 1500;
const RUN_QUIET_MS = 600;

/** An input that produces no readout must not authorize an unrelated background update later. */
const INPUT_RESULT_WINDOW_MS = 5000;

const RESULT_WORDS = {
  finished: 'finished:',
  failed: 'failed:',
  updated: 'updated:',
  ran: 'ran.'
} as const;

const ANNOUNCERS = new WeakMap<RunStore, RunAnnouncer>();

/** @sideEffect Follows `runs` through the app's shared polite announcer on the first call. */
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

/** @sideEffect Cancels the previous input's pending readout. */
function clearResults(state: AnnouncerState): void {
  clearTimeout(state.actTimer);
  clearTimeout(state.resultTimer);
  state.actTimer = undefined;
  state.resultTimer = undefined;
  state.results.clear();
  state.changedReadouts.clear();
  state.input = undefined;
}

/** @sideEffect Coalesces all readouts from the input into one bounded utterance. */
function queueReadout(
  state: AnnouncerState,
  cellName: string,
  text: string | undefined,
  speak: (message: string) => void
): void {
  if (!checkCanSpeakInput(state) || text === undefined) {
    return;
  }
  const short = readShortResult(text);
  if (short === undefined) {
    return;
  }
  state.results.set(cellName, text);
  clearTimeout(state.resultTimer);
  state.resultTimer = setTimeout(() => {
    if (!checkCanSpeakInput(state)) {
      clearResults(state);
      return;
    }
    const current = state.read();
    const results = [...state.results].filter(
      ([name, pending]) =>
        current.cells.get(name)?.status !== 'running' && current.cells.get(name)?.readout === pending
    );
    const message = readShortResult(
      results
        .map(([name, pending]) => `Cell ${name} ${RESULT_WORDS.updated} ${readShortResult(pending)}`)
        .join(' ')
    );
    if (message === undefined) {
      state.resultTimer = undefined;
      return;
    }
    clearResults(state);
    speakResult(
      state,
      message,
      results.map(([name]) => name),
      speak
    );
  }, READOUT_QUIET_MS);
}

/** @sideEffect Observes runtime outcomes for the lifetime of the store. */
function createRunAnnouncer(runs: RunStore, speak: (message: string) => void): RunAnnouncer {
  const state: AnnouncerState = {
    tallies: new Map(),
    cellNames: new Set(),
    actTimer: undefined,
    resultTimer: undefined,
    summaryTimer: undefined,
    results: new Map(),
    readouts: new Map(),
    changedReadouts: new Set(),
    read: runs.read,
    spokenCells: new Set(),
    input: undefined
  };
  const silence = (): void => {
    clearResults(state);
    clearTimeout(state.summaryTimer);
    state.tallies.clear();
    clearSpokenResult(state);
  };
  runs.subscribeRuntimeMessages(report => hear(state, report.message, runs.read(), speak));
  return {
    expect: run => {
      // A control can activate a recorded page before its first run is admitted.
      const hasEarlyInput = state.cellNames.size === 0 && checkCanSpeakInput(state);
      if (run.speech !== 'silent' || !hasEarlyInput) {
        silence();
      }
      state.cellNames = run.cellNames;
      if (run.speech !== 'silent') {
        state.tallies.set(run.runId, {
          speech: run.speech,
          cellName: run.cellName,
          ran: new Map(),
          failed: new Set(),
          skipped: new Set()
        });
      }
    },
    forget: cellNames => {
      for (const cellName of cellNames) {
        invalidateSpokenCell(state, cellName);
        state.results.delete(cellName);
        state.readouts.delete(cellName);
        state.changedReadouts.delete(cellName);
        for (const tally of state.tallies.values()) {
          tally.ran.delete(cellName);
          tally.failed.delete(cellName);
          tally.skipped.delete(cellName);
        }
      }
    },
    silence,
    noteAct: () => {
      silence();
      if (typeof document !== 'undefined') {
        const input = document.activeElement;
        if (input !== document.body) {
          state.input = input ?? undefined;
        }
      }
      state.actTimer = setTimeout(() => {
        state.actTimer = undefined;
        if (!checkCanSpeakInput(state)) {
          clearResults(state);
        }
      }, INPUT_RESULT_WINDOW_MS);
    }
  };
}

/** @sideEffect Queues explicit outcomes and input readouts, leaving automatic runs silent. */
function hear(
  state: AnnouncerState,
  message: RuntimeMessage,
  run: NotebookRun,
  speak: (message: string) => void
): void {
  if (message.type === 'cell-started' || message.type === 'exports-changed') {
    invalidateSpokenCell(state, message.name);
  }
  if (message.type === 'cell-readout') {
    hearReadout(state, message, run, speak);
    return;
  }
  if (message.type === 'run-finished') {
    finishRun(state, message.runId, speak);
    return;
  }
  if (
    (message.type !== 'cell-finished' && message.type !== 'cell-failed' && message.type !== 'cell-skipped') ||
    !state.cellNames.has(message.name)
  ) {
    return;
  }
  countOutcome(state, message, run.cells.get(message.name), speak);
}

/** @sideEffect Tracks changed text even while its cell is running. */
function hearReadout(
  state: AnnouncerState,
  message: Extract<RuntimeMessage, {readonly type: 'cell-readout'}>,
  run: NotebookRun,
  speak: (message: string) => void
): void {
  if (!state.cellNames.has(message.name) || state.readouts.get(message.name) === message.text) {
    return;
  }
  state.readouts.set(message.name, message.text);
  invalidateSpokenCell(state, message.name);
  if (!checkCanSpeakInput(state)) {
    return;
  }
  state.changedReadouts.add(message.name);
  if (run.cells.get(message.name)?.status !== 'running') {
    queueReadout(state, message.name, message.text, speak);
  }
}

/** @sideEffect Debounces explicit completions without queuing stale results. */
function finishRun(state: AnnouncerState, runId: number, speak: (message: string) => void): void {
  const tally = state.tallies.get(runId);
  state.tallies.delete(runId);
  if (tally === undefined) {
    return;
  }
  clearTimeout(state.summaryTimer);
  state.summaryTimer = setTimeout(() => {
    if (!refreshCurrentResults(tally, state.read())) {
      return;
    }
    const summary = describeRun(tally);
    if (summary !== undefined) {
      speakResult(state, summary, tally.ran.keys(), speak);
    }
  }, RUN_QUIET_MS);
}

/** @sideEffect Reads the displayed result at speech time and drops superseded completions. */
function refreshCurrentResults(tally: RunTally, run: NotebookRun): boolean {
  for (const [name, previous] of tally.ran) {
    const current = run.cells.get(name);
    if (
      current === undefined ||
      current.completedRevision !== previous.completedRevision ||
      current.status !== previous.status
    ) {
      return false;
    }
    tally.ran.set(name, current);
  }
  return true;
}

/** @sideEffect Retires an obsolete result without disturbing urgent announcements. */
function clearSpokenResult(state: AnnouncerState): void {
  if (state.spokenCells.size > 0) {
    clearAnnouncements();
    state.spokenCells.clear();
  }
}

/** @sideEffect Removes a live result as soon as its cell changes. */
function invalidateSpokenCell(state: AnnouncerState, cellName: string): void {
  if (state.spokenCells.has(cellName)) {
    clearSpokenResult(state);
  }
}

/** A slow readout remains relevant while its input has focus, or briefly after the last change. */
function checkCanSpeakInput(state: AnnouncerState): boolean {
  if (state.actTimer !== undefined) {
    return true;
  }
  return state.input !== undefined && state.input.ownerDocument.activeElement === state.input;
}

/** @sideEffect Replaces the previous run result in the shared polite region. */
function speakResult(
  state: AnnouncerState,
  message: string,
  cellNames: Iterable<string>,
  speak: (message: string) => void
): void {
  clearSpokenResult(state);
  for (const cellName of cellNames) {
    state.spokenCells.add(cellName);
  }
  speak(message);
}

/** @sideEffect Retains each cell's last outcome, deferring unfinished readout speech. */
function countOutcome(
  state: AnnouncerState,
  message: Extract<RuntimeMessage, {readonly type: 'cell-finished' | 'cell-failed' | 'cell-skipped'}>,
  cell: CellRun | undefined,
  speak: (message: string) => void
): void {
  if (message.type === 'cell-finished' && state.changedReadouts.has(message.name)) {
    queueReadout(state, message.name, cell?.readout, speak);
  }
  const tally = state.tallies.get(message.runId);
  if (tally === undefined) {
    return;
  }
  tally.ran.delete(message.name);
  tally.failed.delete(message.name);
  tally.skipped.delete(message.name);
  if (message.type === 'cell-skipped') {
    tally.skipped.add(message.name);
    return;
  }
  if (cell === undefined || cell.stop === 'stopped') {
    return;
  }
  tally.ran.set(message.name, cell);
  if (message.type === 'cell-failed') {
    tally.failed.add(message.name);
  }
}

function describeRun(tally: RunTally): string | undefined {
  if (tally.cellName !== undefined) {
    const requested = tally.ran.get(tally.cellName);
    if (requested !== undefined) {
      return describeLoneCell(tally.cellName, requested, tally.failed);
    }
  }
  return describeBatch(tally);
}

function describeBatch({ran, failed, skipped, speech}: RunTally): string | undefined {
  const [only] = ran.size === 1 ? ran : [];
  const ranText =
    only !== undefined && speech === 'summary'
      ? describeLoneCell(only[0], only[1], failed)
      : describeRanCells(ran.size, failed);
  const result =
    only !== undefined && speech === 'batch' && failed.size === 0
      ? describeLoneCell(only[0], only[1], failed)
      : undefined;
  const skippedText = describeSkipped(skipped.size, ran.size === 0 ? 'alone' : 'after');
  const parts = [ranText, result, skippedText].filter(part => part !== undefined);
  return parts.length === 0 ? undefined : parts.join(' ');
}

function describeLoneCell(cellName: string, cell: CellRun, failed: ReadonlySet<string>): string {
  if (failed.has(cellName)) {
    const firstLine = readShortResult(cell.error ?? '');
    return firstLine === undefined
      ? `Cell ${cellName} failed.`
      : `Cell ${cellName} ${RESULT_WORDS.failed} ${firstLine}`;
  }
  return `Cell ${cellName} ${describeCellResult(cell)}`;
}

function describeCellResult(cell: CellRun): string {
  const readout = readShortResult(cell.readout ?? '');
  if (readout !== undefined) {
    return `${RESULT_WORDS.finished} ${readout}`;
  }
  if (cell.display?.kind === 'table') {
    const count = cell.display.rowCount;
    return `finished. ${count} ${count === 1 ? 'row' : 'rows'}.`;
  }
  return describeLogs(cell) ?? describeExports(cell.exports);
}

function describeLogs(cell: CellRun): string | undefined {
  const firstLog = readShortResult(cell.logs[0]?.text ?? '');
  if (firstLog !== undefined && cell.omittedLogs === 0) {
    return `${RESULT_WORDS.finished} ${firstLog}`;
  }
  const lines = cell.logs.length + cell.omittedLogs;
  if (lines > 0) {
    return `finished. ${lines} console ${lines === 1 ? 'line' : 'lines'}.`;
  }
  return undefined;
}

function describeExports(exports: CellRun['exports']): string {
  const [firstExport] = exports;
  if (firstExport !== undefined) {
    return `${RESULT_WORDS.finished} ${readShortResult(`${firstExport.name} = ${firstExport.preview}`)}`;
  }
  return RESULT_WORDS.ran;
}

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

/** The first line, bounded even when the author logs an object or a long error. */
function readShortResult(text: string): string | undefined {
  const firstLine = text.split(/\r?\n/, 1)[0]?.replace(/\s+/g, ' ').trim() ?? '';
  if (firstLine === '') {
    return undefined;
  }
  return firstLine.length > SHORT_RESULT_LENGTH
    ? `${firstLine.slice(0, SHORT_RESULT_LENGTH - TRUNCATION.length)}${TRUNCATION}`
    : firstLine;
}
