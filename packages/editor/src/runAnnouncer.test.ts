import type {RuntimeMessage} from '@typerionlabs/runtime';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {readRunAnnouncer} from '#/runAnnouncer.ts';
import {askToStop} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Constants.
 */

const CHANNEL = 'typerion-runtime';
const SETTLE_MS = 1500;
const INPUT_EXPIRY_MS = 5000;
const CELLS = new Set(['first', 'chart', 'after']);

/*
 * Tests.
 */

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('a requested cell keeps its short result when dependencies and readers also run', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellName: 'chart', cellNames: CELLS});
  for (const name of CELLS) {
    finishCell(runs, 1, name, `${name} result`);
  }
  finish(runs, 1);
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak.mock.calls).toEqual([['Cell chart finished: chart result']]);
});

test('superseded outcomes and rapid repeated runs leave only the latest completion', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellNames: CELLS});
  finishCell(runs, 1, 'first', 'old');
  finish(runs, 1);
  announcer.expect({runId: 2, speech: 'summary', cellNames: CELLS});
  finishCell(runs, 2, 'first', 'new');
  finish(runs, 1);
  finish(runs, 2);
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak.mock.calls).toEqual([['Cell first finished: new']]);
});

test('an input change supersedes an explicit completion waiting to speak', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellNames: CELLS});
  finishCell(runs, 1, 'first', '2');
  finish(runs, 1);
  announcer.noteAct();
  finishCell(runs, 2, 'first', '4');
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak).not.toHaveBeenCalled();
});

test('a background replacement invalidates a completion before its debounce ends', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellNames: CELLS});
  finishCell(runs, 1, 'first', '2');
  finish(runs, 1);
  finishCell(runs, 2, 'first', '4');
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak).not.toHaveBeenCalled();
});

test('automatic outcomes remain silent before and after an input change', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  failCell(runs, 1, 'chart', 'Initial failure');
  finish(runs, 1);
  announcer.noteAct();
  finishCell(runs, 2, 'first', 'Automatic result');
  failCell(runs, 2, 'chart', 'Automatic failure');
  finish(runs, 2);
  vi.advanceTimersByTime(INPUT_EXPIRY_MS);
  expect(speak).not.toHaveBeenCalled();
});

test('repeated outcome reports count once, and imported or stopped cells stay out of summaries', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'batch', cellNames: CELLS});
  finishCell(runs, 1, 'first', '42');
  finishCell(runs, 1, 'first', '42');
  failCell(runs, 1, 'imported', 'Imported failure');
  receive(runs, {channel: CHANNEL, type: 'cell-started', runId: 1, name: 'chart'});
  runs.update(current => askToStop(current, 'chart'));
  failCell(runs, 1, 'chart', 'Stopped');
  finish(runs, 1);
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak.mock.calls).toEqual([['1 cell ran, none failed. Cell first finished: 42']]);
});

test.each(['console', 'error'] as const)('%s speech keeps only a bounded first line', kind => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellNames: CELLS});
  const text = `${'x'.repeat(200)}\nDo not read the second line`;
  if (kind === 'console') {
    finishCell(runs, 1, 'first', text);
  } else {
    failCell(runs, 1, 'first', text);
  }
  finish(runs, 1);
  vi.advanceTimersByTime(SETTLE_MS);
  const [[message]] = speak.mock.calls;
  expect(message).toBe(`Cell first ${kind === 'console' ? 'finished:' : 'failed:'} ${'x'.repeat(119)}…`);
});

test('an input burst speaks one settled readout, with no later background speech', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  finishCell(runs, 1, 'first');
  readout(runs, '40%');
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak).not.toHaveBeenCalled();
  announcer.noteAct();
  readout(runs, '40%');
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak).not.toHaveBeenCalled();
  for (const text of ['50%', '60%']) {
    announcer.noteAct();
    readout(runs, text);
    vi.advanceTimersByTime(300);
  }
  expect(speak).not.toHaveBeenCalled();
  vi.advanceTimersByTime(SETTLE_MS);
  readout(runs, '70%');
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak.mock.calls).toEqual([['Cell first updated: 60%']]);
});

test('an input that starts the first silent run keeps its readout, but a replacement run cancels it', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.noteAct();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  receive(runs, {channel: CHANNEL, type: 'cell-started', runId: 1, name: 'first'});
  readout(runs, '55%');
  finishCell(runs, 1, 'first');
  finish(runs, 1);
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak.mock.calls).toEqual([['Cell first updated: 55%']]);

  announcer.noteAct();
  readout(runs, '56%');
  announcer.expect({runId: 2, speech: 'silent', cellNames: CELLS});
  finishCell(runs, 2, 'first');
  finish(runs, 2);
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak.mock.calls).toEqual([['Cell first updated: 55%']]);
});

test('a clock never settles, and an input that produced no result expires', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  finishCell(runs, 1, 'first');
  announcer.noteAct();
  for (const text of ['1', '2', '3', '4', '5', '6']) {
    readout(runs, text);
    vi.advanceTimersByTime(1000);
  }
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak).not.toHaveBeenCalled();
  announcer.noteAct();
  vi.advanceTimersByTime(INPUT_EXPIRY_MS);
  readout(runs, 'unrelated');
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak).not.toHaveBeenCalled();
});

test('a readout received while running waits for the completed cell', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  announcer.noteAct();
  receive(runs, {channel: CHANNEL, type: 'cell-started', runId: 1, name: 'first'});
  readout(runs, '81');
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak).not.toHaveBeenCalled();
  finishCell(runs, 1, 'first');
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak.mock.calls).toEqual([['Cell first updated: 81']]);
});

test('leaving or deleting the cell cancels pending readout speech', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'silent', cellNames: CELLS});
  finishCell(runs, 1, 'first');
  announcer.noteAct();
  readout(runs, '81');
  announcer.forget(['first']);
  vi.advanceTimersByTime(SETTLE_MS);
  announcer.noteAct();
  readout(runs, '82');
  announcer.silence();
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak).not.toHaveBeenCalled();
});

test('a table result reports its total rows rather than the visible page', () => {
  const {runs, speak, announcer} = createAnnouncedRuns();
  announcer.expect({runId: 1, speech: 'summary', cellNames: CELLS});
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
  vi.advanceTimersByTime(SETTLE_MS);
  expect(speak.mock.calls).toEqual([['Cell first finished. 500 rows.']]);
});

/*
 * Helpers.
 */

function createAnnouncedRuns() {
  const speak = vi.fn<(message: string) => void>();
  const runs = createRunStore();
  return {runs, speak, announcer: readRunAnnouncer(runs, speak)};
}

/** @sideEffect Reports console output followed by completion. */
function finishCell(runs: RunStore, runId: number, name: string, text?: string): void {
  if (text !== undefined) {
    receive(runs, {channel: CHANNEL, type: 'cell-started', runId, name});
    receive(runs, {
      channel: CHANNEL,
      type: 'cell-log',
      runId,
      name,
      entries: [{level: 'log', text}],
      omitted: 0
    });
  }
  receive(runs, {
    channel: CHANNEL,
    type: 'cell-finished',
    runId,
    name,
    durationMs: 8,
    exports: [],
    controls: []
  });
}

/** @sideEffect Reports a failed cell. */
function failCell(runs: RunStore, runId: number, name: string, error: string): void {
  receive(runs, {channel: CHANNEL, type: 'cell-failed', runId, name, durationMs: 8, error});
}

/** @sideEffect Reports a reactive readout without starting another run. */
function readout(runs: RunStore, text: string): void {
  runs.receive({channel: CHANNEL, type: 'cell-readout', name: 'first', text}, 0, new Set([1]));
}

/** @sideEffect Reports a run's completion. */
function finish(runs: RunStore, runId: number): void {
  receive(runs, {channel: CHANNEL, type: 'run-finished', runId});
}

/** @sideEffect Delivers an admitted runtime message. */
function receive(runs: RunStore, message: RuntimeMessage & {readonly runId: number}): void {
  runs.receive(message, 0, new Set([message.runId]));
}
