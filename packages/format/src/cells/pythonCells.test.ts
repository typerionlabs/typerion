import {describe, expect, it} from 'vite-plus/test';

import {listPythonExports} from '#/cells/pythonCells.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/**
 * A megabyte parses in milliseconds when linear; a quadratic or backtracking
 * regression takes minutes, so this catches blowups without failing under
 * shared CPU load.
 */
const CATASTROPHIC_MS = 3000;

/*
 * Tests.
 */

describe('listPythonExports', () => {
  it("reads `__all__`'s names in order, from a list or a tuple", () => {
    expect(listPythonExports('rows = []\n__all__ = [\'rows\', "cutoff"]')).toEqual(['rows', 'cutoff']);
    expect(listPythonExports("__all__ = (\n    'rows',\n)")).toEqual(['rows']);
  });

  it('shares nothing without an `__all__` at the start of a line', () => {
    expect(listPythonExports("rows = []\n    __all__ = ['rows']")).toEqual([]);
  });

  it('scans a megabyte of unclosed `__all__` lines in linear time', () => {
    const source = '__all__ = [\n'.repeat(MEGABYTE / 12);
    expect(computeMilliseconds(() => listPythonExports(source))).toBeLessThan(CATASTROPHIC_MS);
  });
});

/*
 * Helpers.
 */

function computeMilliseconds(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}
