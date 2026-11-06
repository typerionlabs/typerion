import type {CompileProblem} from '@typerionlabs/compiler';
import {expect, test} from 'vitest';

import {computeCellProblems} from '#/cellProblems.ts';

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

  expect(placed).toEqual([
    {
      from: 26,
      to: 29,
      line: 2,
      column: 14,
      severity: 'error',
      message: "Type 'string' is not assignable to type 'number'.",
      code: 'TS2322'
    }
  ]);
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
