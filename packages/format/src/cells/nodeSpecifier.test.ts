import {describe, expect, it} from 'vite-plus/test';

import {checkIsNodeSpecifier} from '#/cells/nodeSpecifier.ts';

/*
 * Tests.
 */

describe('checkIsNodeSpecifier', () => {
  it('takes a node, scoped or not, and no built-in module, cell, package or malformed name', () => {
    expect(checkIsNodeSpecifier('typerion:constants/physics')).toBe(true);
    expect(checkIsNodeSpecifier('typerion:@lab/constants')).toBe(true);
    expect(checkIsNodeSpecifier('typerion:view')).toBe(false);
    expect(checkIsNodeSpecifier('cell:constants')).toBe(false);
    expect(checkIsNodeSpecifier('constants/physics')).toBe(false);
    expect(checkIsNodeSpecifier('typerion:constants/Physics')).toBe(false);
    expect(checkIsNodeSpecifier('typerion:constants/physics/light')).toBe(false);
  });

  it('takes no specifier that would name a folder above its own, or an empty one', () => {
    const hostile = [
      'typerion:../constants',
      'typerion:physics/..',
      'typerion:physics/../../etc',
      'typerion:./constants',
      'typerion:physics//constants',
      'typerion:/constants',
      'typerion:physics/',
      'typerion:@/constants',
      'typerion:constants/physics\n',
      'typerion:physics\\constants'
    ];

    expect(hostile.filter(checkIsNodeSpecifier)).toEqual([]);
  });
});
