import {readNotebookFile} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {findLargestDataCell} from '#/lib/sizeRefusal.ts';

/*
 * Tests.
 */

test('names the Data cell with the most bytes, the first on a tie, and ignores other cells', () => {
  const notebook = readNotebook([
    '```ts {#code}\nexport const words = "a long cell that is not data at all";\n```',
    '```csv {#short}\nname\nabcd\n```',
    '```csv {#accented}\nname\nñññ\n```',
    '```csv {#tied}\nname\nñññ\n```'
  ]);

  expect(findLargestDataCell(notebook)).toBe('accented');
});

test('names no cell in a notebook without Data cells', () => {
  expect(findLargestDataCell(readNotebook(['```ts {#code}\nexport const total = 1;\n```']))).toBeUndefined();
});

/*
 * Helpers.
 */

function readNotebook(cells: readonly string[]) {
  const notebook = readNotebookFile(`---\ntyperion: 1\n---\n\n${cells.join('\n\n')}\n`).notebook;
  if (notebook === undefined) {
    throw new Error('Expected the notebook to read.');
  }
  return notebook;
}
