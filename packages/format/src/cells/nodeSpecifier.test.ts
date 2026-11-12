import {describe, expect, it} from 'vite-plus/test';

import {checkIsNodeSpecifier} from '#/cells/nodeSpecifier.ts';

/*
 * Tests.
 */

describe('checkIsNodeSpecifier', () => {
  it('takes a node, scoped or not, and no built-in module, cell, package or malformed name', () => {
    expect(checkIsNodeSpecifier('typerion:physics/constants')).toBe(true);
    expect(checkIsNodeSpecifier('typerion:@lab/constants')).toBe(true);
    expect(checkIsNodeSpecifier('typerion:view')).toBe(false);
    expect(checkIsNodeSpecifier('cell:constants')).toBe(false);
    expect(checkIsNodeSpecifier('physics/constants')).toBe(false);
    expect(checkIsNodeSpecifier('typerion:Physics/constants')).toBe(false);
    expect(checkIsNodeSpecifier('typerion:physics/constants/light')).toBe(false);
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
      'typerion:physics/constants\n',
      'typerion:physics\\constants'
    ];

    expect(hostile.filter(checkIsNodeSpecifier)).toEqual([]);
  });
});
