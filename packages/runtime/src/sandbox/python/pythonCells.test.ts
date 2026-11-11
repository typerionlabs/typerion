import {listPythonCellImports} from '@typerionlabs/format/cells';
import {describe, expect, test} from 'vite-plus/test';

import {computePythonModulePath, describeOutOfMemory} from '#/sandbox/python/pythonCells.ts';

/*
 * Tests.
 */

describe('computePythonModulePath and listPythonCellImports', () => {
  test('name a dashed cell by underscores in Python, and read it back by its own name', () => {
    const module = computePythonModulePath('fetch-users');
    expect(listPythonCellImports(`from ${module} import rows`)).toEqual(['fetch-users']);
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
