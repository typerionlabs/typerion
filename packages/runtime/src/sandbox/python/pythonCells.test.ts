import {describe, expect, test} from 'vite-plus/test';

import {
  computePythonModulePath,
  describeOutOfMemory,
  listPythonCellImports,
  readPythonInput
} from '#/sandbox/python/pythonCells.ts';
import {signal, untrack} from '#/sandbox/signals.ts';

/*
 * Tests.
 */

describe('computePythonModulePath and listPythonCellImports', () => {
  test('name a dashed cell by underscores in Python, and read it back by its own name', () => {
    expect(computePythonModulePath('fetch-users')).toBe('cell.fetch_users');
    expect(
      listPythonCellImports(
        [
          'from cell.fetch_users import rows',
          '  import cell.totals',
          'from cell.fetch_users import (count,)',
          'from cellar import wine',
          "text = 'from cell.quoted import nothing'",
          'import cell.first_pass, cell.second as second, numpy',
          'from cell import third, fourth_step as fourth',
          'from cell import (',
          '    fifth,',
          ')'
        ].join('\n')
      )
    ).toEqual(['fetch-users', 'third', 'fourth-step', 'fifth', 'totals', 'first-pass', 'second']);
  });
});

describe('readPythonInput', () => {
  test("reads a signal's value, and leaves behind what can't cross, saying what it is", () => {
    const count = signal(3);

    const input = untrack(() =>
      readPythonInput(
        {count, when: new Date(0), double: (value: number) => value * 2, nodes: new WeakSet()},
        'typescript'
      )
    );

    expect(input).toEqual({
      language: 'typescript',
      values: {count: 3, when: new Date(0)},
      leftBehind: {double: 'a function', nodes: 'a value with no Python form'}
    });
  });
});

describe('describeOutOfMemory', () => {
  test("leads Python's bare MemoryError with what to do, and leaves every other error as it is", () => {
    const traceback =
      'Traceback (most recent call last):\n  File "cell:big", line 1, in <module>\nMemoryError';

    expect(describeOutOfMemory(traceback)).toBe(
      `Python ran out of memory: a browser gives it 4 GB at most. Work on less data at once.\n\n${traceback}`
    );
    expect(describeOutOfMemory('ValueError: MemoryError is a name')).toBe(
      'ValueError: MemoryError is a name'
    );
  });
});
