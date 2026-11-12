import {describe, expect, it} from 'vite-plus/test';

import {quoteAuthorText} from '#/authorText.ts';

/*
 * Tests.
 */

describe('quoteAuthorText', () => {
  it('quotes a value of a line or less whole', () => {
    expect(quoteAuthorText('a'.repeat(60))).toBe(`\`${'a'.repeat(60)}\``);
  });

  it('cuts a longer value in the middle, keeping its start and end', () => {
    const quoted = quoteAuthorText(`start${'x'.repeat(1000)}end`);
    expect(quoted).toMatch(/^`startx+…x+end`$/);
    expect(quoted.length).toBeLessThan(60);
  });
});
