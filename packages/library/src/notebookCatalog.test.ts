import {buildNotebook} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {createLibraryResolver} from '#/bindings.ts';
import {readLibraryNotebook} from '#/notebookCatalog.ts';

/*
 * Constants.
 */

/**
 * The published hash of the stars notebook, which an importer's lock pins. Any rewrite of the file,
 * such as a formatter's, changes it.
 */
const STARS_SHA256 = '36d1600d3628b629e6f00ff33a08475671bda4d24dccc930b438d07a8acd82bb';

/** The original's cells, with its star data as the data cell `catalog` reads. */
const STARS_CELLS = [
  'intro',
  'light',
  'why-white',
  'glow',
  'peak',
  'bright-stars',
  'catalog',
  'same-color',
  'measured',
  'compared',
  'diagram',
  'outro',
  'sky',
  'exports'
];

/*
 * Tests.
 */

describe('library notebooks', () => {
  it("holds stars with the original's cells in order, its star data first among them, and no other address", async () => {
    const snapshot = await readLibraryNotebook('examples', 'stars');
    const {notebook, problems} = readNotebookFile(snapshot?.source ?? '');

    expect(snapshot?.sha256).toBe(STARS_SHA256);
    expect(problems).toEqual([]);
    expect(notebook?.cells.map(cell => cell.name)).toEqual(STARS_CELLS);
    expect(await readLibraryNotebook('examples', 'orbits')).toBeUndefined();
  });

  it('builds a draft that imports stars, with its cells captured by path and no network', async () => {
    const tools = await loadCompileTools({
      fetch: () => Promise.reject(new Error('No network in this test.'))
    });
    const draft = readNotebook(`---
typerion: 1
---

\`\`\`ts {#reader}
import {computeGlowColor, stars, temperatureSlider} from 'typerion:examples/stars';
export const brightest = stars[0]?.name;
export const color = computeGlowColor(5772);
export const slider = temperatureSlider(5772);
\`\`\`
`);

    const result = await buildNotebook(tools, draft, createLibraryResolver());

    expect(result.problems).toEqual([]);
    const owner = result.built?.dependencies?.notebooks[0];
    expect(owner?.specifier).toBe('typerion:examples/stars');
    expect([...(owner?.moduleByCell.keys() ?? [])].toSorted()).toEqual([
      'bright-stars',
      'catalog',
      'exports',
      'light',
      'measured'
    ]);
  });
});

/*
 * Helpers.
 */

function readNotebook(source: string): Notebook {
  const {notebook} = readNotebookFile(source);
  if (notebook === undefined) {
    throw new Error('The draft must read.');
  }
  return notebook;
}
