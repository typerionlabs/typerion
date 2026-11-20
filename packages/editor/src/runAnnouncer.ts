/*
 * What a screen reader hears of the editor's runs: the one place run outcomes are spoken, each naming
 * the cell it is about. A run the author pressed for ends in one summary, a run their edit set off
 * speaks only of a cell that failed, and a run the page started as it opened says nothing. The cells'
 * own status lines show these outcomes without speaking them.
 */

import type {RuntimeMessage} from '@typerionlabs/runtime';

import type {NotebookRun} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Types.
 */

/** How much of a run is spoken: its summary, only its failures, or nothing. */
export type RunSpeech = 'summary' | 'failures' | 'silent';

type RunTally = {
  readonly speech: RunSpeech;
  readonly ran: Map<string, number>;
  readonly failed: string[];
  readonly skipped: Set<string>;
};

type CellOutcome = Extract<RuntimeMessage, {readonly type: 'cell-finished' | 'cell-failed' | 'cell-skipped'}>;

type AnnouncerState = {
  readonly tallies: Map<number, RunTally>;
  /**
   * The cells whose failure was spoken, which a failure-only run doesn't speak again until they run clean.
   */
  readonly spokenFailures: Set<string>;
  followed: {readonly runs: RunStore; readonly stop: () => void} | undefined;
  cellNames: ReadonlySet<string>;
};

/*
 * Constants.
 */

/** How many failed cells a summary names before it counts the rest. */
const NAMED_FAILURES = 3;

/*
 * Helpers.
 */

/**
 * Counts each run's cells as they settle, and speaks through `speak`. A run nobody said to expect, as a
 * control's move sets off, speaks only of failures.
 */
export function createRunAnnouncer(speak: (message: string) => void) {
  const state: AnnouncerState = {
    tallies: new Map(),
    spokenFailures: new Set(),
    followed: undefined,
    cellNames: new Set()
  };
  /** @sideEffect Counts `message`, and speaks what it settles. `run` is the run state it led to. */
  const hear = (message: RuntimeMessage, run: NotebookRun): void => {
    if (message.type === 'run-finished') {
      finishRun(state, message.runId, speak);
      return;
    }
    if (checkIsCellOutcome(message) && state.cellNames.has(message.name)) {
      countCell(state, message, run, speak);
    }
  };
  return {
    /**
     * Counts the run `runId` for the speech it gets, of the notebook's `cellNames`. Anything else a run
     * reports, as an imported notebook's cell, isn't spoken.
     * @sideEffect Follows the reports of `runs`.
     */
    expect: (run: {
      readonly runs: RunStore;
      readonly runId: number;
      readonly speech: RunSpeech;
      readonly cellNames: ReadonlySet<string>;
    }): void => {
      const {runs} = run;
      if (state.followed?.runs !== runs) {
        state.followed?.stop();
        const stop = runs.subscribeRuntimeMessages(report => hear(report.message, runs.read()));
        state.followed = {runs, stop};
      }
      state.cellNames = run.cellNames;
      state.tallies.set(run.runId, createTally(run.speech));
    },
    hear
  };
}

/** @sideEffect Speaks a pressed run's summary as it ends, and forgets the run. */
function finishRun(state: AnnouncerState, runId: number, speak: (message: string) => void): void {
  const tally = state.tallies.get(runId);
  state.tallies.delete(runId);
  if (tally?.speech !== 'summary') {
    return;
  }
  for (const cellName of tally.failed) {
    state.spokenFailures.add(cellName);
  }
  const summary = describeRun(tally);
  if (summary !== undefined) {
    speak(summary);
  }
}

/** @sideEffect Counts a cell's outcome in its run, and speaks a failure a failure-only run hears. */
function countCell(
  state: AnnouncerState,
  message: CellOutcome,
  run: NotebookRun,
  speak: (message: string) => void
): void {
  const tally = state.tallies.get(message.runId) ?? createTally('failures');
  state.tallies.set(message.runId, tally);
  if (message.type === 'cell-skipped') {
    tally.skipped.add(message.name);
    return;
  }
  // A run the reader stopped says so in its own status, so the run's speech leaves it out.
  if (message.type === 'cell-failed' && run.cells.get(message.name)?.stop === 'stopped') {
    return;
  }
  tally.ran.set(message.name, message.durationMs);
  if (message.type === 'cell-finished') {
    state.spokenFailures.delete(message.name);
    return;
  }
  tally.failed.push(message.name);
  if (tally.speech === 'failures' && !state.spokenFailures.has(message.name)) {
    state.spokenFailures.add(message.name);
    speak(describeFailure(message.name));
  }
}

function checkIsCellOutcome(message: RuntimeMessage): message is CellOutcome {
  return (
    message.type === 'cell-finished' || message.type === 'cell-failed' || message.type === 'cell-skipped'
  );
}

function createTally(speech: RunSpeech): RunTally {
  return {speech, ran: new Map(), failed: [], skipped: new Set()};
}

/**
 * One sentence for a pressed run. A lone cell that ran says what its status says, as the author knows
 * which cell they pressed. A lone failure names its cell. More cells give a count, then the failures by
 * name, then the cells left out because one failed.
 */
function describeRun({ran, failed, skipped}: RunTally): string | undefined {
  const skippedText = describeSkipped(skipped.size, ran.size === 0 ? 'alone' : 'after');
  const [only] = ran.size === 1 ? ran : [];
  const ranText = only === undefined ? describeRanCells(ran.size, failed) : describeLoneCell(only, failed);
  const parts = [ranText, skippedText].filter(part => part !== undefined);
  return parts.length === 0 ? undefined : parts.join(' ');
}

function describeLoneCell(
  [cellName, durationMs]: readonly [string, number],
  failed: readonly string[]
): string {
  return failed.length === 1 ? describeFailure(cellName) : `Ran in ${Math.round(durationMs)} ms.`;
}

function describeRanCells(count: number, failed: readonly string[]): string | undefined {
  if (count === 0) {
    return undefined;
  }
  const cells = count === 1 ? '1 cell ran' : `${count} cells ran`;
  if (failed.length === 0) {
    return `${cells}.`;
  }
  return `${cells}, ${failed.length} failed: ${listNames(failed)}.`;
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

/** `a`, `a and b`, `a, b and c`, or the first few and how many more. */
function listNames(names: readonly string[]): string {
  if (names.length > NAMED_FAILURES) {
    return `${names.slice(0, NAMED_FAILURES).join(', ')} and ${names.length - NAMED_FAILURES} more`;
  }
  return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
