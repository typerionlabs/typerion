import type {RuntimeMessage} from '@typerionlabs/runtime';
import {expect, test} from 'vitest';

import {createRunAnnouncer} from '#/runAnnouncer.ts';
import type {RunSpeech} from '#/runAnnouncer.ts';
import {IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {NotebookRun} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';

/*
 * Types.
 */

type Outcome = 'finished' | 'failed' | 'skipped' | 'stopped';

/*
 * Constants.
 */

const CHANNEL = 'typerion-runtime';

/** The notebook's cells. Anything else a run reports, as an imported cell, isn't spoken. */
const CELLS = new Set(['first', 'chart', 'map', 'table', 'after', 'apart', 'more']);

/*
 * Tests.
 */

test('a pressed run of one cell says what its status says, or names the cell that failed', () => {
  expect(hearRun('summary', [['first', 'finished']])).toEqual(['Ran in 8 ms.']);
  expect(hearRun('summary', [['chart', 'failed']])).toEqual(['Cell chart failed.']);
});

test('a pressed run of many cells says one summary when it ends, naming its failures', () => {
  const cells: readonly [string, Outcome][] = [
    ['first', 'finished'],
    ['apart', 'finished'],
    ['table', 'finished']
  ];

  expect(hearRun('summary', cells)).toEqual(['3 cells ran.']);
  expect(hearRun('summary', [...cells, ['chart', 'failed'], ['after', 'skipped']])).toEqual([
    '4 cells ran, 1 failed: chart. 1 skipped.'
  ]);
  expect(
    hearRun('summary', [
      ['chart', 'failed'],
      ['map', 'failed'],
      ['table', 'failed'],
      ['more', 'failed'],
      ['first', 'finished']
    ])
  ).toEqual(['5 cells ran, 4 failed: chart, map, table and 1 more.']);
  expect(hearRun('summary', [['after', 'skipped']])).toEqual(['1 cell skipped.']);
  expect(hearRun('summary', [])).toEqual([]);
});

test('a run an edit or a control set off speaks only a failure, once until that cell runs clean', () => {
  const spoken: string[] = [];
  const announcer = createRunAnnouncer(text => spoken.push(text));
  announcer.expect({runs: createRunStore(), runId: 1, speech: 'failures', cellNames: CELLS});
  hear(announcer, 1, [
    ['first', 'finished'],
    ['chart', 'failed']
  ]);
  hear(announcer, 2, [['chart', 'failed']]);
  hear(announcer, 3, [['chart', 'finished']]);
  hear(announcer, 4, [['chart', 'failed']]);

  expect(spoken).toEqual(['Cell chart failed.', 'Cell chart failed.']);
});

test('the run that opens a notebook says nothing, and a stopped cell or an imported one is no failure', () => {
  expect(hearRun('silent', [['chart', 'failed']])).toEqual([]);
  expect(hearRun('summary', [['chart', 'stopped']])).toEqual([]);
  expect(
    hearRun('summary', [
      ['chart', 'stopped'],
      ['first', 'finished']
    ])
  ).toEqual(['Ran in 8 ms.']);
  expect(
    hearRun('summary', [
      ['typerion:examples/stars/light', 'failed'],
      ['first', 'finished']
    ])
  ).toEqual(['Ran in 8 ms.']);
});

/*
 * Helpers.
 */

/** What a run expected with `speech` says as its cells settle and it ends. */
function hearRun(speech: RunSpeech, cells: readonly (readonly [string, Outcome])[]): readonly string[] {
  const spoken: string[] = [];
  const announcer = createRunAnnouncer(text => spoken.push(text));
  announcer.expect({runs: createRunStore(), runId: 1, speech, cellNames: CELLS});
  hear(announcer, 1, cells);
  announcer.hear({channel: CHANNEL, type: 'run-finished', runId: 1}, NO_RUN);
  return spoken;
}

/** @sideEffect Tells `announcer` each cell's outcome in run `runId`. */
function hear(
  announcer: ReturnType<typeof createRunAnnouncer>,
  runId: number,
  cells: readonly (readonly [string, Outcome])[]
): void {
  for (const [name, outcome] of cells) {
    announcer.hear(readMessage(runId, name, outcome), readRun(name, outcome));
  }
}

function readMessage(runId: number, name: string, outcome: Outcome): RuntimeMessage {
  if (outcome === 'finished') {
    return {channel: CHANNEL, type: 'cell-finished', runId, name, durationMs: 8, exports: [], controls: []};
  }
  if (outcome === 'skipped') {
    return {channel: CHANNEL, type: 'cell-skipped', runId, name, blockedBy: 'chart'};
  }
  return {channel: CHANNEL, type: 'cell-failed', runId, name, durationMs: 8, error: 'No chart today.'};
}

/** The run state a cell's outcome leaves, which says whether the reader stopped it. */
function readRun(name: string, outcome: Outcome): NotebookRun {
  const stop = outcome === 'stopped' ? 'stopped' : 'none';
  return {...NO_RUN, cells: new Map([[name, {...IDLE_RUN, status: 'failed', stop}]])};
}
