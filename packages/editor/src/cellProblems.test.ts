import type {CompileProblem} from '@typerionlabs/compiler';
import {expect, test} from 'vitest';

import {
  checkCellProblemIsShownAsError,
  checkIsTypeCheckerCode,
  checkProblemsStopRun,
  computeCellProblems,
  contextualizeCellProblems
} from '#/cellProblems.ts';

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
    ['ts2322', 'ty-invalid-assignment', 'lua-param-type-mismatch', 'py-unshared', 'r-unshared'].map(
      checkIsTypeCheckerCode
    )
  ).toEqual([true, true, true, true, true]);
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
      code: 'cell-import-invalid',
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
  {code: 'lua-param-type-mismatch', isStopping: false},
  {code: 'lua-syntax-error', isStopping: false},
  {code: 'typescript-cell-code-import', isStopping: false},
  {code: 'py-unshared', isStopping: true},
  {code: 'ts1109', isStopping: true},
  {code: 'ts2322', isStopping: false}
] as const)('placing $code retains whether it stops execution', ({code, isStopping}) => {
  const placed = computeCellProblems(
    [{kind: 'cell', cell: 'a', range: undefined, code, severity: 'error', message: ''}],
    'a',
    'value'
  );
  expect(checkProblemsStopRun(placed)).toBe(isStopping);
});

test.each([
  {code: 'ts2322', isShownAsError: true},
  {code: 'ty-invalid-assignment', isShownAsError: false},
  {code: 'lua-param-type-mismatch', isShownAsError: false}
] as const)(
  'placing $code, with its code dropped from display, keeps whether it shows as an error',
  ({code, isShownAsError}) => {
    const [placed] = computeCellProblems(
      [{kind: 'cell', cell: 'a', range: undefined, code, severity: 'error', message: ''}],
      'a',
      'value'
    );
    expect(checkCellProblemIsShownAsError({...placed, code: undefined})).toBe(isShownAsError);
  }
);

test.each([
  {code: 'ty-invalid-syntax', isSyntaxError: true},
  {code: 'lua-syntax-error', isSyntaxError: true},
  {code: 'lua-param-type-mismatch', isSyntaxError: undefined}
] as const)('placing $code marks a syntax error: $isSyntaxError', ({code, isSyntaxError}) => {
  const placed = computeCellProblems(
    [{kind: 'cell', cell: 'a', range: undefined, code, severity: 'error', message: ''}],
    'a',
    'value'
  );
  expect(placed[0]?.isSyntaxError).toBe(isSyntaxError);
});

test.each(['idle', 'running', 'failed', 'skipped', 'finished'] as const)(
  'unknown imports use existing run context only while their upstream is %s',
  status => {
    const placed = computeCellProblems(
      [
        {
          kind: 'cell',
          cell: 'use',
          range: undefined,
          code: 'ts18046',
          severity: 'error',
          message: "'rows' is of type 'unknown'.",
          unknownCell: 'source'
        },
        {
          kind: 'cell',
          cell: 'use',
          range: undefined,
          code: 'ts18046',
          severity: 'error',
          message: "'own' is of type 'unknown'."
        },
        {
          kind: 'cell',
          cell: 'use',
          range: undefined,
          code: 'ts2345',
          severity: 'error',
          message: 'Wrong argument.'
        }
      ],
      'use',
      'rows.map()'
    );
    const contextual = contextualizeCellProblems(
      placed,
      new Map([['source', {status, completedRevision: 0}]])
    );
    const existing = "`cell:source` hasn't run, so this cell can't read it.";
    const expected = status === 'finished' ? placed[0]?.message : `${placed[0]?.message}\n${existing}`;
    expect(contextual.map(problem => problem.message)).toEqual([
      expected,
      "'own' is of type 'unknown'.",
      'Wrong argument.'
    ]);
    expect(contextualizeCellProblems(placed, new Map())[0]?.message).toContain(existing);
  }
);

test('an ordinary upstream rerun does not add missing-cell context to an intentionally unknown type', () => {
  const placed = computeCellProblems(
    [
      {
        kind: 'cell',
        cell: 'use',
        range: undefined,
        code: 'ts18046',
        severity: 'error',
        message: "'rows' is of type 'unknown'.",
        unknownCell: 'source'
      }
    ],
    'use',
    'rows.map()'
  );
  const running = new Map([['source', {status: 'running' as const, completedRevision: 1}]]);
  expect(contextualizeCellProblems(placed, running)).toEqual(placed);
  const failed = new Map([['source', {status: 'failed' as const, completedRevision: 1}]]);
  expect(contextualizeCellProblems(placed, failed)[0]?.message).toContain("hasn't run");
});
