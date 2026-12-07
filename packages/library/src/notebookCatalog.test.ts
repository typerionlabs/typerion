import {buildNotebook} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {RESERVED_WORKSPACES} from '@typerionlabs/format/cells';
import {describe, expect, it} from 'vite-plus/test';

import {createLibraryResolver} from '#/bindings.ts';
import {CONSTANTS_SETS} from '#/catalog.ts';
import {LIBRARY_NODES, LIBRARY_SECTIONS, readLibraryNotebook} from '#/notebookCatalog.ts';

/*
 * Constants.
 */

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
  it('keeps articles in Examples and how-to sections in Learn, in reading order', async () => {
    expect(
      LIBRARY_SECTIONS.filter(section => section.tab === 'examples').map(section => section.section)
    ).toEqual(['articles']);
    expect(
      LIBRARY_SECTIONS.filter(section => section.tab === 'learn').map(section => section.heading)
    ).toEqual(['Languages', 'Cells', 'Packages', 'Chart types', 'Web']);
    expect(LIBRARY_NODES.filter(node => node.section === 'start').map(node => node.name)).toEqual([
      'typescript-imports',
      'python-imports',
      'r-imports',
      'lua-imports'
    ]);
    expect(LIBRARY_NODES.filter(node => node.section === 'packages').map(node => node.name)).toEqual([
      'packages',
      'python-packages',
      'r-packages',
      'lua-packages'
    ]);
    expect(LIBRARY_NODES.filter(node => node.section === 'articles').map(node => node.name)).toEqual([
      'stars',
      'orbits',
      'sailing',
      'phyllotaxis',
      'exoplanets',
      'forecast',
      'epicycles',
      'ray-tracer'
    ]);
    expect(await readLibraryNotebook('examples', 'checkout')).toBeUndefined();
  });

  it('groups constants separately from examples and keeps every node in a listed section', () => {
    const sections = new Set(LIBRARY_SECTIONS.map(({section}) => section));
    for (const node of LIBRARY_NODES) {
      expect(sections.has(node.section)).toBe(true);
      expect(node.section === 'constants').toBe(node.kind === 'constants');
    }
    expect(LIBRARY_NODES.filter(node => node.section === 'constants').map(node => node.name)).toEqual([
      'math',
      'physics',
      'astronomy'
    ]);
  });

  it('titles each notebook as its own file does, and each constants set from the set itself', async () => {
    for (const node of LIBRARY_NODES) {
      if (node.kind === 'notebook') {
        const snapshot = await readLibraryNotebook(node.workspace, node.name);
        const {notebook} = readNotebookFile(snapshot?.source ?? '');
        expect([node.title, node.summary]).toEqual([notebook?.title, notebook?.summary]);
      } else {
        const set = CONSTANTS_SETS.find(
          ({workspace, name}) => workspace === node.workspace && name === node.name
        );
        expect([node.title, node.summary]).toEqual([set?.title, set?.summary]);
      }
    }
  });

  it('keeps every workspace clear of the names a Python or R import reserves', () => {
    expect(LIBRARY_NODES.filter(node => Object.hasOwn(RESERVED_WORKSPACES, node.workspace))).toEqual([]);
  });

  it('resolves each listed node, and lists every constants set', async () => {
    const resolve = createLibraryResolver();

    const kinds = await Promise.all(
      LIBRARY_NODES.map(async node => (await resolve(`typerion:${node.workspace}/${node.name}`)).kind)
    );

    expect(kinds).toEqual(LIBRARY_NODES.map(node => (node.kind === 'notebook' ? 'notebook' : 'found')));
    expect(LIBRARY_NODES.filter(node => node.kind === 'constants')).toHaveLength(CONSTANTS_SETS.length);
  });

  it("holds stars with the original's cells in order, its star data first among them, and nothing at an address it doesn't hold", async () => {
    const snapshot = await readLibraryNotebook('examples', 'stars');
    const {notebook, problems} = readNotebookFile(snapshot?.source ?? '');

    expect(problems).toEqual([]);
    expect(notebook?.cells.map(cell => cell.name)).toEqual(STARS_CELLS);
    expect(await readLibraryNotebook('examples', 'chart-types')).toBeUndefined();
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
