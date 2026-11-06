import {expect, test} from 'vitest';

import {computeCellStatus} from '#/cellStatus.ts';
import {IDLE_RUN} from '#/runStates.ts';

/*
 * Tests.
 */

test('a type error outranks the last run, which no longer reflects the code', () => {
  const finished = {...IDLE_RUN, status: 'finished' as const, durationMs: 3};
  const problem = {
    from: 0,
    to: 1,
    line: 1,
    column: 1,
    severity: 'error' as const,
    message: '',
    code: undefined
  };

  expect(computeCellStatus([problem], finished, 'unedited')).toMatchObject({
    text: '1 type error',
    tone: 'error'
  });
  expect(computeCellStatus([], finished, 'edited')).toMatchObject({text: 'Ran in 3 ms, edited since'});
});

test('a run the reader stopped says how long it ran, not that it failed', () => {
  const stopped = {...IDLE_RUN, status: 'failed' as const, durationMs: 12_400, stop: 'stopped' as const};
  const failed = {...stopped, stop: 'none' as const};

  expect(computeCellStatus([], stopped, 'unedited')).toMatchObject({
    text: 'Stopped after 12 s.',
    tone: 'error'
  });
  expect(computeCellStatus([], failed, 'unedited')).toMatchObject({text: 'Failed'});
});
