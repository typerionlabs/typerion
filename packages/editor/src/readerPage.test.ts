import {readNotebookFile} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {READER_PAGE_VERSION, readReaderPage} from '#/readerPage.ts';

/*
 * Constants.
 */

const PIN = 'a'.repeat(64);

/*
 * Tests.
 */

test('holds only what a reader reads, with no key left undefined, so it crosses as JSON unchanged', () => {
  const page = readReaderPage(
    readNotebook(
      '---\ntyperion: 1\ntitle: Stars\nsummary: Light.\nreviewed: null\n---\n\n```ts {#a .wide}\nexport const a = 1;\n```\n'
    )
  );

  expect(page).toEqual({
    version: READER_PAGE_VERSION,
    title: 'Stars',
    summary: 'Light.',
    cells: [{name: 'a', language: 'ts', source: 'export const a = 1;'}]
  });
  expect(JSON.parse(JSON.stringify(page))).toEqual(page);
});

test("keeps a cell's read parts and view, and the lock's files, when the notebook has them", () => {
  const page = readReaderPage(
    readNotebook(
      `---\ntyperion: 1\n---\n\n\`\`\`ts {#a read=output}\nexport const a = 1;\n\`\`\`\n\n\`\`\`toml {.lock}\n[data]\n"data/stars.csv" = "${PIN}"\n\`\`\`\n`
    )
  );

  expect(page.cells[0]?.read).toEqual(['output']);
  expect(page.files).toEqual({'data/stars.csv': PIN});
});

/*
 * Helpers.
 */

function readNotebook(text: string) {
  const notebook = readNotebookFile(text).notebook;
  if (notebook === undefined) {
    throw new Error('The page fixture did not read.');
  }
  return notebook;
}
