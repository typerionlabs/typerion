import {describe, expect, inject, test} from 'vite-plus/test';

import {BUILT_IN_EXPORTS} from '#/sandbox/builtInModules.ts';

/*
 * Constants.
 */

const DECLARED = inject('declaredBuiltInExports');

const NOT_YET = ['typerion:react', 'typerion:sql', 'typerion:text'];

/*
 * Tests.
 */

describe('BUILT_IN_EXPORTS', () => {
  test('gives the modules the compiler declares, but those not yet built', () => {
    expect(Object.keys(DECLARED).toSorted()).toEqual(
      [...Object.keys(BUILT_IN_EXPORTS), ...NOT_YET].toSorted()
    );
  });

  test.each(Object.keys(BUILT_IN_EXPORTS))('gives exactly the values %s declares', specifier => {
    expect(BUILT_IN_EXPORTS[specifier]?.toSorted()).toEqual(DECLARED[specifier]?.toSorted());
  });
});
