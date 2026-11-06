import {describe, expect, test} from 'vite-plus/test';

import {
  computePythonModulePath,
  describeOutOfMemory,
  listPythonCellImports
} from '#/sandbox/python/pythonCells.ts';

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
