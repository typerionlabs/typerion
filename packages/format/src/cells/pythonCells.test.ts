import {describe, expect, it} from 'vite-plus/test';

import {findPythonExportName, listPythonExports} from '#/cells/pythonCells.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/**
 * A megabyte parses in milliseconds when linear. A quadratic or backtracking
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

describe('findPythonExportName', () => {
  it('finds a name inside its quotes in a plain list or tuple, either quote', () => {
    const source = 'rows = []\n__all__ = [\n    \'rows\',\n    "cutoff",\n]';
    const place = findPythonExportName(source, 'cutoff');
    expect(place === undefined ? undefined : source.slice(place.from, place.to)).toBe('cutoff');
    expect(findPythonExportName("__all__ = ('rows',)", 'rows')).toEqual({from: 12, to: 16});
  });

  it('finds no single place in an `__all__` a rename could not follow', () => {
    expect(findPythonExportName("__all__ = ['rows'] + ['more']", 'rows')).toBeUndefined();
    expect(findPythonExportName("__all__ = ['rows',  # kept\n]", 'rows')).toBeUndefined();
    expect(findPythonExportName("__all__ = ['rows', 'rows']", 'rows')).toBeUndefined();
    expect(findPythonExportName("__all__ = ['cutoff']", 'rows')).toBeUndefined();
    expect(findPythonExportName('rows = []', 'rows')).toBeUndefined();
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
