import type {RuntimeMessage} from '@typerionlabs/runtime';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {OPENING_QUIET_MS, readRunAnnouncer} from '#/runAnnouncer.ts';
import type {RunSpeech} from '#/runAnnouncer.ts';
import {askToStop} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Types.
 */

type Outcome = 'finished' | 'failed' | 'skipped' | 'stopped';

type Report = readonly [cellName: string, outcome: Outcome];

/*
 * Constants.
 */

const CHANNEL = 'typerion-runtime';
const INTERACTION_PAUSE_MS = 1000;

/** The notebook's cells. Anything else a run reports, as an imported cell, isn't spoken. */
const CELLS = new Set(['first', 'chart', 'map', 'table', 'after', 'apart', 'more']);

/*
 * Tests.
 */

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('a pressed run of one cell says what its status says, or names the cell that failed', () => {
  expect(hearRun('summary', [['first', 'finished']])).toEqual(['Cell first ran.']);
  expect(hearRun('summary', [['chart', 'failed']])).toEqual(['Cell chart failed: No chart today.']);
});

test('a pressed run of many cells says one summary when it ends, naming its failures', () => {
  const cells: readonly Report[] = [
    ['first', 'finished'],
    ['apart', 'finished'],
    ['table', 'finished']
  ];

  expect(hearRun('summary', cells)).toEqual(['3 cells ran, none failed.']);
  expect(hearRun('summary', [...cells, ['chart', 'failed'], ['after', 'skipped']])).toEqual([
    '4 cells ran, 1 failed. First failure: chart. 1 skipped.'
  ]);
  expect(
    hearRun('summary', [
      ['chart', 'failed'],
      ['map', 'failed'],
      ['table', 'failed'],
      ['more', 'failed'],
      ['first', 'finished']
    ])
  ).toEqual(['5 cells ran, 4 failed. First failure: chart.']);
  expect(hearRun('summary', [['after', 'skipped']])).toEqual(['1 cell skipped.']);
  expect(hearRun('summary', [])).toEqual([]);
});

test('a cell that reports twice in one run counts once, by its last outcome', () => {
  expect(
    hearRun('summary', [
      ['chart', 'failed'],
      ['chart', 'failed']
    ])
  ).toEqual(['Cell chart failed: No chart today.']);
  expect(
    hearRun('summary', [
      ['chart', 'failed'],
      ['first', 'finished'],
      ['chart', 'finished']
    ])
  ).toEqual(['2 cells ran, none failed.']);
});

test('a run an edit or a control set off speaks only a failure, once until that cell runs clean', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'failures', cellNames: CELLS});
  announcer.noteAct();
  report(runs, 1, [
    ['first', 'finished'],
    ['chart', 'failed']
  ]);
  report(runs, 2, [['chart', 'failed']]);
  report(runs, 3, [['chart', 'finished']]);
  report(runs, 4, [['chart', 'failed']]);

  expect(spoken).toEqual(['Updating results.', 'Cell chart failed.', 'Cell chart failed.']);
});

test('a rerun nobody announced says nothing until someone acts, then speaks its failures', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  finish(runs, 1);
  report(runs, 1, [['chart', 'failed']]);
  announcer.noteAct();
  report(runs, 1, [['map', 'failed']]);

  expect(spoken).toEqual(['Updating results.', 'Cell map failed.']);
});

test('a cell that takes the name of a renamed or deleted failing cell is heard when it fails', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'failures', cellNames: CELLS});
  announcer.noteAct();
  report(runs, 1, [['chart', 'failed']]);
  announcer.forget(['chart']);
  report(runs, 2, [['chart', 'failed']]);

  expect(spoken).toEqual(['Updating results.', 'Cell chart failed.', 'Cell chart failed.']);
});

test('the run that opens a notebook says nothing, and a stopped cell or an imported one is no failure', () => {
  expect(hearRun('silent', [['chart', 'failed']])).toEqual([]);
  expect(hearRun('summary', [['chart', 'stopped']])).toEqual([]);
  expect(
    hearRun('summary', [
      ['chart', 'stopped'],
      ['first', 'finished']
    ])
  ).toEqual(['Cell first ran.']);
  expect(
    hearRun('summary', [
      ['typerion:examples/stars/light', 'failed'],
      ['first', 'finished']
    ])
  ).toEqual(['Cell first ran.']);
});

test('a run a newer one supersedes says nothing as it ends, and the newer one says its own summary', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellNames: CELLS});
  report(runs, 1, [['chart', 'failed']]);
  announcer.expect({runId: 2, speech: 'summary', cellNames: CELLS});
  report(runs, 2, [['first', 'finished']]);
  finish(runs, 1);
  finish(runs, 2);

  expect(spoken).toEqual(['Cell first ran.']);
});

test('a run a newer one superseded stays quiet after someone acts, as Run all, then Run, then a move', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellNames: CELLS});
  report(runs, 1, [['first', 'finished']]);
  announcer.expect({runId: 2, speech: 'summary', cellNames: CELLS});
  report(runs, 2, [['apart', 'finished']]);
  finish(runs, 2);
  announcer.noteAct();
  report(runs, 1, [['chart', 'failed']]);
  finish(runs, 1);

  expect(spoken).toEqual(['Cell apart ran.', 'Updating results.']);
});

test('the run a page opens with names the cells that failed as it ends, and says nothing when clean', () => {
  expect(
    hearRun('opening', [
      ['first', 'finished'],
      ['apart', 'finished']
    ])
  ).toEqual([]);
  expect(
    hearRun('opening', [
      ['first', 'finished'],
      ['chart', 'failed'],
      ['after', 'skipped']
    ])
  ).toEqual(['1 cell failed: chart.']);
  expect(
    hearRun('opening', [
      ['chart', 'failed'],
      ['map', 'failed'],
      ['table', 'failed']
    ])
  ).toEqual(['3 cells failed: chart, map and table.']);
});

test('a cell a page reaches as it opens counts in its opening, and one reached later fails silently', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'opening', cellNames: CELLS});
  finish(runs, 1);
  report(runs, 1, [['first', 'finished']]);
  vi.advanceTimersByTime(OPENING_QUIET_MS - 1);
  report(runs, 1, [['chart', 'failed']]);
  vi.advanceTimersByTime(OPENING_QUIET_MS);
  report(runs, 1, [['map', 'failed']]);
  vi.advanceTimersByTime(OPENING_QUIET_MS);

  expect(spoken).toEqual(['1 cell failed: chart.']);
});

test("someone's act ends the opening, so its rerun's failure is theirs, named as it comes", () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'opening', cellNames: CELLS});
  finish(runs, 1);
  report(runs, 1, [['first', 'finished']]);
  announcer.noteAct();
  report(runs, 1, [['chart', 'failed']]);
  vi.advanceTimersByTime(OPENING_QUIET_MS);

  expect(spoken).toEqual(['Updating results.', 'Cell chart failed.']);
});

test("an imported notebook's cells keep no opening open, so the page's own failure is named", () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'opening', cellNames: CELLS});
  finish(runs, 1);
  report(runs, 1, [
    ['typerion:examples/stars/light', 'failed'],
    ['chart', 'failed']
  ]);
  report(runs, 1, [['typerion:examples/stars/dark', 'stopped']]);
  vi.advanceTimersByTime(OPENING_QUIET_MS);

  expect(spoken).toEqual(['1 cell failed: chart.']);
});

test('a page whose runtime goes away says nothing after, though its opening was still settling', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'opening', cellNames: CELLS});
  report(runs, 1, [['chart', 'failed']]);
  finish(runs, 1);
  announcer.silence();
  vi.advanceTimersByTime(OPENING_QUIET_MS);

  expect(spoken).toEqual([]);
});

test.each([
  {entries: [{level: 'log', text: '56'}], omitted: 0, expected: 'Cell first finished: 56'},
  {
    entries: [{level: 'log', text: 'x'.repeat(121)}],
    omitted: 0,
    expected: 'Cell first finished. 1 console line.'
  },
  {
    entries: [{level: 'log', text: 'latest'}],
    omitted: 2,
    expected: 'Cell first finished. 3 console lines.'
  }
] as const)('a console outcome stays brief with $omitted omitted lines', ({entries, omitted, expected}) => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellNames: CELLS});
  receive(runs, {channel: CHANNEL, type: 'cell-started', runId: 1, name: 'first'});
  receive(runs, {
    channel: CHANNEL,
    type: 'cell-log',
    runId: 1,
    name: 'first',
    entries: [...entries],
    omitted
  });
  receive(runs, readOutcome(1, 'first', 'finished'));
  finish(runs, 1);
  expect(spoken).toEqual([expected]);
});

test('a single table reports the total row count rather than its first page', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellNames: CELLS});
  receive(runs, {channel: CHANNEL, type: 'cell-started', runId: 1, name: 'first'});
  receive(runs, {
    channel: CHANNEL,
    type: 'cell-finished',
    runId: 1,
    name: 'first',
    durationMs: 8,
    exports: [],
    controls: [],
    display: {
      kind: 'table',
      tableId: 1,
      columns: [{name: 'value', align: 'end'}],
      rows: [['1'], ['2']],
      rowCount: 500
    }
  });
  finish(runs, 1);
  expect(spoken).toEqual(['Cell first finished. 500 rows.']);
});

test('a control speaks only its settled readout, and later background changes stay quiet', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  report(runs, 1, [['first', 'finished']]);
  const readout = (text: string): void => {
    runs.receive({channel: CHANNEL, type: 'cell-readout', name: 'first', text}, 0, new Set([1]));
  };
  readout('40%');
  vi.advanceTimersByTime(OPENING_QUIET_MS);
  expect(spoken).toEqual([]);
  announcer.noteAct();
  readout('55%');
  vi.advanceTimersByTime(300);
  announcer.noteAct();
  readout('56%');
  vi.advanceTimersByTime(300);
  expect(spoken).toEqual(['Updating results.']);
  vi.advanceTimersByTime(OPENING_QUIET_MS);
  expect(spoken).toEqual(['Updating results.', 'Cell first updated: 56%']);
  readout('57%');
  vi.advanceTimersByTime(OPENING_QUIET_MS);
  expect(spoken).toEqual(['Updating results.', 'Cell first updated: 56%']);
});

test('a new control burst speaks progress after a quiet pause while an earlier run is pending', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  announcer.noteAct();
  receive(runs, {channel: CHANNEL, type: 'cell-started', runId: 1, name: 'first'});
  vi.advanceTimersByTime(INTERACTION_PAUSE_MS);
  announcer.noteAct();
  expect(spoken).toEqual(['Updating results.', 'Updating results.']);
});

test('a control result waits for completion, and leaving cancels pending speech', () => {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  announcer.noteAct();
  receive(runs, {channel: CHANNEL, type: 'cell-started', runId: 1, name: 'first'});
  runs.receive({channel: CHANNEL, type: 'cell-readout', name: 'first', text: '81'}, 0, new Set([1]));
  vi.advanceTimersByTime(OPENING_QUIET_MS);
  expect(spoken).toEqual(['Updating results.']);
  receive(runs, readOutcome(1, 'first', 'finished'));
  vi.advanceTimersByTime(OPENING_QUIET_MS);
  expect(spoken).toEqual(['Updating results.', 'Cell first finished: 81']);
  announcer.noteAct();
  runs.receive({channel: CHANNEL, type: 'cell-readout', name: 'first', text: '82'}, 0, new Set([1]));
  announcer.silence();
  vi.advanceTimersByTime(OPENING_QUIET_MS);
  expect(spoken).toEqual(['Updating results.', 'Cell first finished: 81', 'Updating results.']);
});

/*
 * Helpers.
 */

function createAnnouncedRuns(): {
  readonly runs: RunStore;
  readonly spoken: string[];
  readonly announcer: ReturnType<typeof readRunAnnouncer>;
} {
  const spoken: string[] = [];
  const runs = createRunStore();
  return {runs, spoken, announcer: readRunAnnouncer(runs, text => spoken.push(text))};
}

/** What a run expected with `speech` says as its cells settle and it ends. */
function hearRun(speech: RunSpeech, cells: readonly Report[]): readonly string[] {
  const {runs, spoken, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech, cellNames: CELLS});
  report(runs, 1, cells);
  finish(runs, 1);
  vi.advanceTimersByTime(OPENING_QUIET_MS);
  return spoken;
}

/** @sideEffect Reports each cell's start and outcome in run `runId`, a stopped one stopped first. */
function report(runs: RunStore, runId: number, cells: readonly Report[]): void {
  for (const [name, outcome] of cells) {
    receive(runs, {channel: CHANNEL, type: 'cell-started', runId, name});
    if (outcome === 'stopped') {
      runs.update(current => askToStop(current, name));
    }
    receive(runs, readOutcome(runId, name, outcome));
  }
}

/** @sideEffect Reports that run `runId` ended. */
function finish(runs: RunStore, runId: number): void {
  receive(runs, {channel: CHANNEL, type: 'run-finished', runId});
}

function receive(runs: RunStore, message: RuntimeMessage & {readonly runId: number}): void {
  runs.receive(message, 0, new Set([message.runId]));
}

function readOutcome(
  runId: number,
  name: string,
  outcome: Outcome
): RuntimeMessage & {readonly runId: number} {
  if (outcome === 'finished') {
    return {channel: CHANNEL, type: 'cell-finished', runId, name, durationMs: 8, exports: [], controls: []};
  }
  if (outcome === 'skipped') {
    return {channel: CHANNEL, type: 'cell-skipped', runId, name, blockedBy: 'chart'};
  }
  return {channel: CHANNEL, type: 'cell-failed', runId, name, durationMs: 8, error: 'No chart today.'};
}
