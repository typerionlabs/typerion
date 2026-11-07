import {describe, expect, inject, test} from 'vite-plus/test';

import {BUILT_IN_EXPORTS} from '#/sandbox/builtInModules.ts';

/*
 * Constants.
 */

const DECLARED = inject('declaredBuiltInExports');

/*
 * Tests.
 */

describe('BUILT_IN_EXPORTS', () => {
  test('gives exactly the modules the compiler declares', () => {
    expect(Object.keys(DECLARED).toSorted()).toEqual(Object.keys(BUILT_IN_EXPORTS).toSorted());
  });

  test.each(Object.keys(BUILT_IN_EXPORTS))('gives exactly the values %s declares', specifier => {
    expect(BUILT_IN_EXPORTS[specifier]?.toSorted()).toEqual(DECLARED[specifier]?.toSorted());
  });
});
