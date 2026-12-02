import {describe, expect, it} from 'vite-plus/test';

import {
  checkHasPythonSets,
  findPythonExportName,
  listPythonExports,
  readPythonExports
} from '#/cells/pythonCells.ts';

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
  it.each([
    "from cell.a import a; b: int = a + 1; __all__ = ['b']",
    'b = 2; __all__ = ["b"]; print(b)',
    "b = 2; __all__ = ('b',)",
    "b = 2; __all__ = [\n'b', # public\n]",
    "b = 2; __all__: list[str] = ['b',]",
    "b = 2; __all__ = []; __all__ += ['b']",
    "b = 2; __all__ = (); __all__ += ('b',)",
    "b = 2; __all__ = []; __all__.append('b')",
    "b = 2; __all__ = []; __all__.extend(['b'])",
    "b = 2; __all__ = ['old']; __all__ = ['b']",
    String.raw`b = 2; __all__ = ['\u0062']`,
    "b = 2; __all__ = [r'b']",
    "b = 2; __all__ = [] + ['b']",
    "b = 2; __all__ = ['''b''']"
  ])('reads the final Python exports in %s', source => {
    expect(readPythonExports(source)).toEqual({names: ['b'], isDynamic: false});
  });

  it.each([
    '__all__ = compute_names()',
    "__all__ = ['b'] + extras",
    "__all__ = ['b']; __all__.append(name)",
    "__all__ = ['b']; __all__.remove('b')",
    "if condition: __all__ = ['b']",
    '__all__ = [name for name in names]'
  ])('reports exports that require execution in %s', source => {
    expect(readPythonExports(source)).toEqual({names: [], isDynamic: true});
  });

  it('ignores strings, comments and ordinary code without exports', () => {
    expect(listPythonExports(`value = "__all__ = ['fake']"\n# __all__ = ["fake"]`)).toEqual([]);
  });

  it('scans a megabyte of unclosed `__all__` lines in linear time', {tags: ['@timing']}, () => {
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
    expect(findPythonExportName('__all__ = names', 'rows')).toBeUndefined();
    expect(findPythonExportName("__all__ = ['rows',  # kept\n]", 'rows')).toEqual({from: 12, to: 16});
    expect(findPythonExportName("__all__ = ['rows', 'rows']", 'rows')).toBeUndefined();
    expect(findPythonExportName("__all__ = ['cutoff']", 'rows')).toBeUndefined();
    expect(findPythonExportName('rows = []', 'rows')).toBeUndefined();
  });
});

describe('checkHasPythonSets', () => {
  it.each([
    'values = set(["east", "west"])',
    'values = {"east", "west"}',
    'values = {value for value in ["east", "west"]}',
    'values = ｓｅｔ(["east", "west"])'
  ])('finds hash-ordered values in %s', source => {
    expect(checkHasPythonSets(source)).toBe(true);
  });

  it('keeps dictionaries, member calls and quoted set syntax deterministic', () => {
    expect(checkHasPythonSets('values = {"east": 1}\naxes.set(title="set({east})")\n# set(["east"])')).toBe(
      false
    );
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
