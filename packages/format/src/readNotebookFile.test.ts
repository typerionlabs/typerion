import {describe, expect, it} from 'vite-plus/test';

import {readNotebookFile} from '#/readNotebookFile.ts';

/*
 * Constants.
 */

const FILE = [
  '---',
  'typerion: 1',
  '---',
  '',
  'Prose with no marker.',
  '',
  '<!-- cell intro -->',
  '',
  'Marked prose.',
  '',
  '```ts {#a}',
  'export const a = 1;',
  '```',
  ''
].join('\n');

/*
 * Tests.
 */

describe('readNotebookFile', () => {
  it("gives each cell's line and its source's first line, in cell order", () => {
    expect(readNotebookFile(FILE).positions).toEqual([
      {name: 'text', line: 5, sourceLine: 5},
      {name: 'intro', line: 7, sourceLine: 8},
      {name: 'a', line: 11, sourceLine: 12}
    ]);
  });
});
