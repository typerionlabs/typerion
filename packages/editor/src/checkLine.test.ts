import {expect, test} from 'vitest';

import type {CellProblem} from '#/cellProblems.ts';
import {computeCheckLine} from '#/checkLine.ts';
import type {CheckState} from '#/state/check.ts';

/*
 * Constants.
 */

const CHECKED: CheckState = {kind: 'checked', errorCount: 0, notebookProblem: undefined, checkMs: 12.4};

const TYPE_ERROR: CellProblem = {
  from: 0,
  to: 1,
  line: 1,
  column: 1,
  severity: 'error',
  message: '',
  code: 'TS2322',
  isTypeError: true
};

/*
 * Tests.
 */

test('a count says how long its check took', () => {
  expect(computeCheckLine(CHECKED, undefined, [], 'ready')).toEqual({
    text: 'No type errors · 12 ms',
    tone: 'ok'
  });
  expect(computeCheckLine(CHECKED, undefined, [TYPE_ERROR, TYPE_ERROR, TYPE_ERROR], 'ready')).toEqual({
    text: '3 type errors · 12 ms',
    tone: 'error'
  });
});

test('the line says what it waits for: the type checker first, then the runtime, then a recheck', () => {
  expect(computeCheckLine({kind: 'checking', round: 'first'}, undefined, [], 'loading').text).toBe(
    'Loading the type checker…'
  );
  expect(computeCheckLine({kind: 'checking', round: 'again'}, undefined, [], 'loading').text).toBe(
    'Loading the runtime…'
  );
  expect(computeCheckLine(CHECKED, undefined, [], 'loading').text).toBe('Loading the runtime…');
  expect(computeCheckLine({kind: 'checking', round: 'again'}, undefined, [], 'ready').text).toBe(
    'Type-checking…'
  );
});

test('a checker that crashed or never answered says the type checker crashed, and why', () => {
  const crashed: CheckState = {kind: 'unanswered', message: 'The checker stopped unexpectedly.'};

  expect(computeCheckLine(crashed, undefined, [], 'loading')).toEqual({
    text: 'The type checker crashed: The checker stopped unexpectedly.',
    tone: 'error'
  });
});
