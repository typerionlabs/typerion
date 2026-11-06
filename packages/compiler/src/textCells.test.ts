import {describe, expect, it} from 'vite-plus/test';

import {compileTextCell} from '#/textCells.ts';

/*
 * Tests.
 */

describe('compileTextCell', () => {
  it('maps generated code to the start of the expression before it, or the first', () => {
    const markdown = 'A ${a} and ${b}.';
    const text = compileTextCell(markdown, []);
    if (text === undefined) {
      throw new Error('Expected a module.');
    }
    expect(text.mapOffset(0)).toBe(markdown.indexOf('a}'));
    expect(text.mapOffset(text.typescript.length - 1)).toBe(markdown.indexOf('b}'));
  });
});
