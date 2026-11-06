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
