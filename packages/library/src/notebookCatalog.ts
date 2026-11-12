/// <reference types="./notebookImports.d.ts" />

import {computePublishedNotebookHash} from '@typerionlabs/format';
import type {PublishedNotebookSnapshot} from '@typerionlabs/format';

import {CONSTANTS_SETS} from '#/catalog.ts';
import type {LibraryNode, LibrarySection} from '#/types/nodes.ts';

/*
 * Constants.
 */

/** Every front-page section in its order, with its heading, before the ones without an entry are left out. */
const SECTIONS: readonly {readonly section: LibrarySection; readonly heading: string}[] = [
  {section: 'start', heading: 'Start here'},
  {section: 'cells', heading: 'Cells'},
  {section: 'packages', heading: 'Packages'},
  {section: 'chart-types', heading: 'Chart types'},
  {section: 'articles', heading: 'Articles'},
  {section: 'web', heading: 'Web'},
  {section: 'libraries', heading: 'Libraries'}
];

/**
 * The library's notebooks, each with what the front page says of it and how its source loads. Each
 * loads only when a notebook imports it, so a page that never does stays light, which is why its title
 * and summary are written here as well as in its file.
 */
const NOTEBOOKS: readonly (LibraryNode & {readonly load: () => Promise<{readonly default: string}>})[] = [
  {
    kind: 'notebook',
    workspace: 'examples',
    name: 'text-cells',
    section: 'cells',
    title: 'Text cells',
    summary: 'Everything a text cell can write, with an example of each.',
    load: () => import('#/notebooks/text-cells.typerion.md?raw')
  },
  {
    kind: 'notebook',
    workspace: 'examples',
    name: 'packages',
    section: 'packages',
    title: 'JavaScript packages',
    summary: 'Five kinds of JavaScript library a cell can import, from a 3D renderer to one with no types.',
    load: () => import('#/notebooks/packages.typerion.md?raw')
  },
  {
    kind: 'notebook',
    workspace: 'examples',
    name: 'stars',
    section: 'articles',
    title: 'The colors of stars',
    summary: "Light from heat, and why a star's color is its temperature.",
    load: () => import('#/notebooks/stars.typerion.md?raw')
  },
  {
    kind: 'notebook',
    workspace: 'examples',
    name: 'orbits',
    section: 'articles',
    title: 'Orbits',
    summary: "Kepler's three laws, and how the planets move around the Sun.",
    load: () => import('#/notebooks/orbits.typerion.md?raw')
  },
  {
    kind: 'notebook',
    workspace: 'examples',
    name: 'sailing',
    section: 'articles',
    title: 'Sailing upwind',
    summary: 'Sails and keels, and how a boat makes its way against the wind.',
    load: () => import('#/notebooks/sailing.typerion.md?raw')
  },
  {
    kind: 'notebook',
    workspace: 'examples',
    name: 'phyllotaxis',
    section: 'articles',
    title: 'Phyllotaxis',
    summary: 'The golden angle, and why sunflower seeds spiral.',
    load: () => import('#/notebooks/phyllotaxis.typerion.md?raw')
  },
  {
    kind: 'notebook',
    workspace: 'examples',
    name: 'frameworks',
    section: 'web',
    title: 'Web UI frameworks',
    summary: 'React, Vue, Solid and lit-html, beside the plain DOM, all following one slider.',
    load: () => import('#/notebooks/frameworks.typerion.md?raw')
  },
  {
    kind: 'notebook',
    workspace: 'examples',
    name: 'graphics',
    section: 'web',
    title: 'Web graphics',
    summary: 'Four ways to draw in a browser: Canvas 2D, SVG, PixiJS, and three.js.',
    load: () => import('#/notebooks/graphics.typerion.md?raw')
  }
];

/** What the library holds, notebooks and constants sets alike, in the order the front page lists it. */
export const LIBRARY_NODES: readonly LibraryNode[] = orderBySection([
  ...NOTEBOOKS.map(({kind, workspace, name, section, title, summary}): LibraryNode => ({
    kind,
    workspace,
    name,
    section,
    title,
    summary
  })),
  ...CONSTANTS_SETS.map((set): LibraryNode => ({
    kind: 'constants',
    workspace: set.workspace,
    name: set.name,
    section: 'libraries',
    title: set.title,
    summary: set.summary
  }))
]);

/** The front page's sections that have something in them, in order. */
export const LIBRARY_SECTIONS: readonly {readonly section: LibrarySection; readonly heading: string}[] =
  SECTIONS.filter(({section}) => LIBRARY_NODES.some(node => node.section === section));

const LOAD_BY_ADDRESS: ReadonlyMap<string, () => Promise<{readonly default: string}>> = new Map(
  NOTEBOOKS.map(notebook => [`${notebook.workspace}/${notebook.name}`, notebook.load])
);

/**
 * The library notebook at `<workspace>/<name>`, as an importer receives it, or `undefined` for an
 * address the library doesn't hold.
 * @sideEffect Loads the notebook's source.
 */
export async function readLibraryNotebook(
  workspace: string,
  name: string
): Promise<PublishedNotebookSnapshot | undefined> {
  const load = LOAD_BY_ADDRESS.get(`${workspace}/${name}`);
  if (load === undefined) {
    return undefined;
  }
  const {default: source} = await load();
  return {source, manifest: [], sha256: await computePublishedNotebookHash(source, [])};
}

/*
 * Helpers.
 */

/** Section by section, keeping each section's own order. */
function orderBySection(nodes: readonly LibraryNode[]): readonly LibraryNode[] {
  return SECTIONS.flatMap(({section}) => nodes.filter(node => node.section === section));
}
