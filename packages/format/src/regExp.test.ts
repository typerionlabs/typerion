import {describe, expect, it} from 'vite-plus/test';

import {escapeRegExp} from '#/regExp.ts';

/*
 * Tests.
 */

describe('escapeRegExp', () => {
  it('matches text full of pattern syntax literally, with or without the `u` flag', () => {
    const text = String.raw`a.b*c+d?e^f$g{h}i(j)k|l[m]n\o/p`;

    for (const flags of ['', 'u']) {
      const pattern = new RegExp(`^${escapeRegExp(text)}$`, flags);
      expect(pattern.test(text)).toBe(true);
      expect(pattern.test(text.replace('.', 'x'))).toBe(false);
    }
  });
});
