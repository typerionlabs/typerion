import type {CompileProblem} from '@typerionlabs/compiler';
import {expect, test} from 'vitest';

import {checkIsTypeCheckerCode, checkProblemsStopRun, computeCellProblems} from '#/cellProblems.ts';

/*
 * Tests.
 */

test("a problem's lines and columns become offsets into its cell's source, with TypeScript's code", () => {
  const problems: readonly CompileProblem[] = [
    {
      kind: 'cell',
      cell: 'area',
      range: {line: 2, column: 14, endLine: 2, endColumn: 17},
      severity: 'error',
      code: 'ts2322',
      message: "Type 'string' is not assignable to type 'number'."
    },
    {kind: 'cell', cell: 'other', range: undefined, severity: 'error', code: 'ts1', message: 'Elsewhere.'}
  ];

  const placed = computeCellProblems(problems, 'area', 'const a = 1;\nconst b: n = "x";');

  expect(placed).toMatchObject([
    {
      from: 26,
      to: 29,
      line: 2,
      column: 14,
      severity: 'error',
      message: "Type 'string' is not assignable to type 'number'.",
      code: 'TS2322',
      isTypeError: true
    }
  ]);
});

test("a type checker's code marks its problem a type error, and the compiler's own never does", () => {
  const imported: CompileProblem = {
    kind: 'cell',
    cell: 'area',
    range: undefined,
    severity: 'error',
    code: 'import-from-below',
    message: 'A cell can only import a cell above it.'
  };

  expect(computeCellProblems([imported], 'area', 'x')[0]?.isTypeError).toBe(false);
  expect(
    ['ts2322', 'ty-invalid-assignment', 'py-unshared', 'r-unshared'].map(checkIsTypeCheckerCode)
  ).toEqual([true, true, true, true]);
  expect(
    ['import-from-below', 'package-untyped', 'tsx', 'py-other', 'r-other'].map(checkIsTypeCheckerCode)
  ).toEqual([false, false, false, false, false]);
});

test('a range past a source that shrank since its check is clamped to the source', () => {
  const problems: readonly CompileProblem[] = [
    {
      kind: 'cell',
      cell: 'a',
      range: {line: 3, column: 1, endLine: 3, endColumn: 9},
      severity: 'error',
      code: 'unknown-cell',
      message: 'Gone.'
    }
  ];

  expect(computeCellProblems(problems, 'a', 'one\ntwo')).toMatchObject([{from: 7, to: 7, code: undefined}]);
});

test.each([
  {severity: 'error', stopsRun: true},
  {severity: 'warning', stopsRun: false},
  {severity: 'info', stopsRun: false},
  {severity: 'unused', stopsRun: false},
  {severity: undefined, stopsRun: false}
] as const)('a cell whose problem is $severity stops running: $stopsRun', ({severity, stopsRun}) => {
  expect(checkProblemsStopRun([{severity: 'warning'}, {severity}])).toBe(stopsRun);
});

test.each([
  {code: 'ty-invalid-assignment', isStopping: false},
  {code: 'typescript-cell-code-import', isStopping: false},
  {code: 'py-unshared', isStopping: true},
  {code: 'ts2322', isStopping: true}
])('placing $code retains whether it stops execution', ({code, isStopping}) => {
  const placed = computeCellProblems(
    [{kind: 'cell', cell: 'a', range: undefined, code, severity: 'error', message: ''}],
    'a',
    'value'
  );
  expect(checkProblemsStopRun(placed)).toBe(isStopping);
});
