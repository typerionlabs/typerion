import {expect, test} from 'vitest';

import type {CellProblem} from '#/cellProblems.ts';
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
    code: 'TS2322',
    isTypeError: true
  };

  expect(computeCellStatus([problem], finished, 'unedited', 'ts')).toMatchObject({
    text: '1 type error',
    tone: 'error'
  });
  expect(computeCellStatus([problem], finished, 'unedited', 'ts', 'queued').tone).toBe('error');
  expect(computeCellStatus([problem], finished, 'unedited', 'ts', 'requested').tone).toBe('busy');
});

test('a run the reader stopped says how long it ran, not that it failed', () => {
  const stopped = {...IDLE_RUN, status: 'failed' as const, durationMs: 12_400, stop: 'stopped' as const};
  const failed = {...stopped, stop: 'none' as const};

  expect(computeCellStatus([], stopped, 'unedited', 'ts')).toMatchObject({
    text: 'Stopped after 12 s.',
    tone: 'error'
  });
  expect(computeCellStatus([], failed, 'unedited', 'ts')).toMatchObject({text: 'Failed'});
});

test('the header says type errors only when a type checker found every one', () => {
  const finished = {...IDLE_RUN, status: 'finished' as const, durationMs: 3};
  const typeError = readError('type checker');
  const missingPackage = readError('package check');

  expect(computeCellStatus([typeError, typeError], finished, 'unedited', 'ts')).toMatchObject({
    text: '2 type errors',
    shortText: '2 errors'
  });
  expect(computeCellStatus([missingPackage], finished, 'unedited', 'ts')).toMatchObject({
    text: '1 error',
    shortText: '1 error'
  });
  expect(computeCellStatus([typeError, typeError, missingPackage], finished, 'unedited', 'ts')).toMatchObject(
    {
      text: '3 errors'
    }
  );
});

test('a cell kept out of a run for an error above waits on that cell, muted, though its own error outranks the wait', () => {
  const held = {...IDLE_RUN, status: 'finished' as const, durationMs: 3, waitingOn: 'stars'};

  expect(computeCellStatus([], held, 'unedited', 'ts')).toEqual({
    text: 'Waiting on stars',
    shortText: 'Waiting',
    shortKind: 'word',
    tone: 'muted',
    goesTo: 'waited-on cell',
    isSilent: true
  });
  expect(computeCellStatus([readError('type checker')], held, 'unedited', 'ts')).toMatchObject({
    text: '1 type error'
  });
});

test("a run's progress and outcome change silently, while an error or a wait for a file is still spoken", () => {
  const silent = (['idle', 'running', 'finished', 'failed', 'skipped'] as const).map(
    status => computeCellStatus([], {...IDLE_RUN, status}, 'unedited', 'ts').isSilent
  );
  const stopped = {...IDLE_RUN, status: 'failed' as const, stop: 'stopped' as const};

  expect(silent).toEqual([true, true, true, true, true]);
  expect(computeCellStatus([], stopped, 'unedited', 'ts').isSilent).toBeUndefined();
  expect(computeCellStatus([readError('type checker')], IDLE_RUN, 'unedited', 'ts').isSilent).toBeUndefined();
  expect(
    computeCellStatus([], {...IDLE_RUN, waitingForFile: 'stars', status: 'failed'}, 'unedited', 'ts').isSilent
  ).toBeUndefined();
});

test('a data cell names its errors as values that don’t fit, and goes to the first', () => {
  const finished = {...IDLE_RUN, status: 'finished' as const, durationMs: 3};
  const misfit = readError('package check');

  expect(computeCellStatus([misfit], finished, 'unedited', 'data')).toEqual({
    text: '1 value doesn’t fit',
    shortText: '1 to fix',
    shortKind: 'word',
    tone: 'error',
    goesTo: 'first error'
  });
  expect(computeCellStatus([misfit, misfit], finished, 'unedited', 'data')).toMatchObject({
    text: '2 values don’t fit',
    shortText: '2 to fix'
  });
});

test('advice uses a quiet notice without hiding a failed run or a stopping error', () => {
  const advice = {...readError('type checker'), isRunStopping: false};
  const finished = {...IDLE_RUN, status: 'finished' as const};
  expect(computeCellStatus([advice], finished, 'unedited', 'py')).toMatchObject({
    text: '1 notice',
    tone: 'muted'
  });
  expect(computeCellStatus([advice, advice], finished, 'unedited', 'py')).toMatchObject({
    text: '2 notices',
    tone: 'muted'
  });
  expect(computeCellStatus([advice], {...IDLE_RUN, status: 'failed'}, 'unedited', 'py')).toMatchObject({
    text: 'Failed',
    tone: 'error'
  });
  expect(computeCellStatus([advice, readError('type checker')], finished, 'unedited', 'py')).toMatchObject({
    text: '1 type error',
    tone: 'error'
  });
});

/*
 * Helpers.
 */

function readError(foundBy: 'type checker' | 'package check'): CellProblem {
  const isTypeError = foundBy === 'type checker';
  return {from: 0, to: 1, line: 1, column: 1, severity: 'error', message: '', code: undefined, isTypeError};
}
