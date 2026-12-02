import {expect, test} from 'vitest';

import type {CellProblem} from '#/cellProblems.ts';
import {computeCheckLine} from '#/checkLine.ts';
import type {CheckState} from '#/state/check.ts';

/*
 * Constants.
 */

const CHECKED = {kind: 'checked', errorCount: 0, notebookProblem: undefined, checkMs: 12.4} as const;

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

test('a count says how long its check took, apart from what screen readers hear', () => {
  expect(computeCheckLine(CHECKED, undefined, [], 'ready')).toEqual({
    heard: 'No type errors',
    wait: undefined,
    timing: ' · 12 ms',
    tone: 'ok'
  });
  expect(computeCheckLine(CHECKED, undefined, [TYPE_ERROR, TYPE_ERROR, TYPE_ERROR], 'ready')).toMatchObject({
    heard: '3 type errors',
    timing: ' · 12 ms',
    tone: 'error'
  });
});

test('the line shows what it waits for, while screen readers keep the outcome it replaces', () => {
  const again: CheckState = {kind: 'checking', previous: CHECKED};

  expect(computeCheckLine({kind: 'checking', previous: undefined}, undefined, [], 'loading')).toMatchObject({
    heard: undefined,
    wait: 'Loading the type checker…'
  });
  expect(computeCheckLine(again, undefined, [], 'loading')).toMatchObject({
    heard: 'No type errors',
    wait: 'Loading the runtime…'
  });
  expect(computeCheckLine(CHECKED, undefined, [], 'loading').wait).toBe('Loading the runtime…');
  expect(computeCheckLine(again, undefined, [], 'ready')).toMatchObject({
    heard: 'No type errors',
    wait: 'Type-checking…',
    tone: 'muted'
  });
});

test('only a checker that answered with an error crashed, and one that never answered says why', () => {
  const crashed: CheckState = {kind: 'crashed', message: 'Too much recursion.'};
  const unanswered: CheckState = {kind: 'unanswered', message: 'The checker stopped unexpectedly.'};

  expect(computeCheckLine(crashed, undefined, [], 'loading')).toMatchObject({
    heard: 'The type checker crashed: Too much recursion.',
    wait: undefined,
    tone: 'error'
  });
  expect(computeCheckLine(unanswered, undefined, [], 'ready').heard).toBe(
    'The checker stopped unexpectedly.'
  );
});

test('author advice is quiet and only run-stopping problems enter the error count', () => {
  const advice = {...TYPE_ERROR, isRunStopping: false};
  expect(computeCheckLine(CHECKED, undefined, [advice], 'ready')).toMatchObject({
    heard: '1 notice',
    tone: 'muted'
  });
  expect(computeCheckLine(CHECKED, undefined, [advice, TYPE_ERROR], 'ready')).toMatchObject({
    heard: '1 type error',
    tone: 'error'
  });
});
