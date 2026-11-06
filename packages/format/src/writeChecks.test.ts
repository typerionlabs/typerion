import {describe, expect, it} from 'vite-plus/test';

import {checkIsSameValue} from '#/writeChecks.ts';

/*
 * Tests.
 */

describe('checkIsSameValue', () => {
  it('treats a missing key as one set to undefined', () => {
    expect(checkIsSameValue({a: 1, b: undefined}, {a: 1})).toBe(true);
  });

  it('compares dates by the time they hold', () => {
    expect(checkIsSameValue(new Date(0), new Date(0))).toBe(true);
    expect(checkIsSameValue(new Date(0), new Date(1))).toBe(false);
  });
});
