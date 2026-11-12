import {describe, expect, it} from 'vite-plus/test';

import {findPythonPinProblem} from '#/pythonPins.ts';

/*
 * Constants.
 */

/**
 * Versions PyPI serves for real projects, in their own spellings, which the rule can only ever let
 * through: an epoch, pre, post and dev releases in each separator style, a leading `v`, mixed case, and
 * local versions.
 */
const SERVED_VERSIONS = [
  '1.2.0',
  '2024.1',
  '0.23-1',
  '1!2.0',
  '1.0a1',
  '1.0-alpha.1',
  '1.0.0rc2',
  '1.0.0.RC2',
  '2.0b3',
  '1.0.post2',
  '1.0-1',
  '1.0.dev3',
  '1.0.0.dev0+abc.1',
  'v1.4',
  '1.0+ubuntu-1',
  '20.0.0.post1.dev5'
];

/*
 * Tests.
 */

describe('findPythonPinProblem', () => {
  it.each(SERVED_VERSIONS)('lets the served version %s through', version => {
    expect(findPythonPinProblem('milo-typed', version)).toBe(undefined);
  });

  it('names a version that is no version, and a name that is no name, without a remedy', () => {
    expect(findPythonPinProblem('milo-typed', 'not a version')).toBe(
      "The lock's PyPI version for `milo-typed`, `not a version`, isn't a version"
    );
    expect(findPythonPinProblem('milo-typed', '')).toBe(
      "The lock's PyPI version for `milo-typed`, ``, isn't a version"
    );
    expect(findPythonPinProblem('x y', '1.0')).toBe("The lock's PyPI package `x y` isn't a package name");
    expect(findPythonPinProblem('-leading', '1.0')).toBe(
      "The lock's PyPI package `-leading` isn't a package name"
    );
  });

  it("cuts an author's long value short, so a sentence stays readable", () => {
    const problem = findPythonPinProblem('milo-typed', 'x'.repeat(500)) ?? '';

    expect(problem.length).toBeLessThan(200);
    expect(problem).toContain('…');
  });
});
