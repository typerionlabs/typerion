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

const MALFORMED_COLUMN_ATTRIBUTES = [
  ['key=""', 'invalid-column-name'],
  ['key=%zz', 'invalid-column-name'],
  ['key=%ED%A0%80', 'invalid-column-name'],
  ['set="%20 %zz"', 'invalid-column-name'],
  ['set="first  second"', 'invalid-column-name'],
  ['types="%zz:text"', 'invalid-column-type'],
  ['types="first:text:ignored"', 'invalid-column-type']
] as const;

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

  it.each(MALFORMED_COLUMN_ATTRIBUTES)('refuses malformed column metadata %s', (attributes, code) => {
    const source = [
      '---',
      'typerion: 1',
      '---',
      '',
      `\`\`\`csv {#data ${attributes}}`,
      'name',
      'value',
      '```'
    ].join('\n');
    const result = readNotebookFile(source);
    expect(result.notebook).toBeUndefined();
    expect(result.problems).toEqual([expect.objectContaining({severity: 'error', code, line: 5})]);
  });
});
