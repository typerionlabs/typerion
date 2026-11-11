import {describe, expect, it} from 'vite-plus/test';

import {findExportsCell} from '#/cells/exportsCell.ts';

/*
 * Tests.
 */

describe('findExportsCell', () => {
  it('takes the last code cell of any language, past trailing text', () => {
    const cells = [
      {name: 'intro', language: 'md'},
      {name: 'data', language: 'data'},
      {name: 'model', language: 'py'},
      {name: 'outro', language: 'md'}
    ] as const;
    expect(findExportsCell(cells)?.name).toBe('model');
  });

  it('finds none in a notebook of text', () => {
    expect(findExportsCell([{name: 'intro', language: 'md'}] as const)).toBeUndefined();
  });
});
