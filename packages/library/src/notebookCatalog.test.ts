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

/**
 * The published hash of the stars notebook, which an importer's lock pins. Any rewrite of the file,
 * such as a formatter's, changes it.
 */
const STARS_SHA256 = '2cab645d835b3a710862419c04fc7ff90b94f93a529751d281c23206ecd70bf4';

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
  it('lists what it holds in front-page order, and only the sections that hold something', () => {
    expect(LIBRARY_SECTIONS).toEqual([
      {section: 'start', heading: 'Start here'},
      {section: 'cells', heading: 'Cells'},
      {section: 'packages', heading: 'Packages'},
      {section: 'chart-types', heading: 'Chart types'},
      {section: 'articles', heading: 'Articles'},
      {section: 'web', heading: 'Web'},
      {section: 'libraries', heading: 'Libraries'}
    ]);
    expect(LIBRARY_NODES.map(node => `${node.section} ${node.kind} ${node.workspace}/${node.name}`)).toEqual([
      'start notebook examples/typescript-imports',
      'start notebook examples/python-imports',
      'start notebook examples/r-imports',
      'cells notebook examples/text-cells',
      'cells notebook examples/data-cells',
      'cells notebook examples/sql-cells',
      'cells notebook examples/diagrams',
      'cells notebook examples/files',
      'cells notebook examples/charts',
      'packages notebook examples/packages',
      'packages notebook examples/python-packages',
      'packages notebook examples/r-packages',
      'chart-types notebook examples/over-time-and-spread',
      'chart-types notebook examples/comparing',
      'chart-types notebook examples/parts-and-flows',
      'chart-types notebook examples/maps',
      'articles notebook examples/stars',
      'articles notebook examples/orbits',
      'articles notebook examples/sailing',
      'articles notebook examples/phyllotaxis',
      'articles notebook examples/exoplanets',
      'articles notebook examples/forecast',
      'web notebook examples/frameworks',
      'web notebook examples/graphics',
      'libraries constants constants/math',
      'libraries constants constants/physics',
      'libraries constants constants/astronomy'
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
    expect(LIBRARY_NODES.filter(node => RESERVED_WORKSPACES.has(node.workspace))).toEqual([]);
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

    expect(snapshot?.sha256).toBe(STARS_SHA256);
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
