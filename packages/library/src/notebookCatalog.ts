/// <reference types="./notebookImports.d.ts" />

import {computePublishedNotebookHash} from '@typerionlabs/format';
import type {PublishedNotebookSnapshot} from '@typerionlabs/format';

import {CONSTANTS_SETS} from '#/catalog.ts';
import {CATALOG_ADDRESSES} from '#/catalogAddresses.ts';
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
 * The library's notebooks, each with what the front page says of it, how its source loads, and how its
 * reader build loads. A source loads only when a notebook imports it, and a build only when its article
 * is read, so a page that does neither stays light, which is why the title and summary are written here
 * as well as in the file. `tools/library-builds` writes the builds.
 */
const NOTEBOOKS: readonly (LibraryNode & {
  readonly load: () => Promise<{readonly default: string}>;
  readonly build: () => Promise<{readonly default: string}>;
})[] = [
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.typescriptImports,
    section: 'start',
    title: 'TypeScript imports',
    summary: 'Every module a TypeScript cell can import, with an example of each.',
    load: () => import('#/notebooks/typescript-imports.typerion.md?raw'),
    build: () => import('#/builds/typescript-imports.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.pythonImports,
    section: 'start',
    title: 'Python imports',
    summary: 'Every module a Python cell can import, with an example of each.',
    load: () => import('#/notebooks/python-imports.typerion.md?raw'),
    build: () => import('#/builds/python-imports.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.rImports,
    section: 'start',
    title: 'R imports',
    summary: 'Everything an R cell can read and show, with an example of each.',
    load: () => import('#/notebooks/r-imports.typerion.md?raw'),
    build: () => import('#/builds/r-imports.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.textCells,
    section: 'cells',
    title: 'Text cells',
    summary: 'Everything a text cell can write, with an example of each.',
    load: () => import('#/notebooks/text-cells.typerion.md?raw'),
    build: () => import('#/builds/text-cells.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.dataCells,
    section: 'cells',
    title: 'Data cells',
    summary: 'Everything a data cell can hold, with an example of each.',
    load: () => import('#/notebooks/data-cells.typerion.md?raw'),
    build: () => import('#/builds/data-cells.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.sqlCells,
    section: 'cells',
    title: 'SQL cells',
    summary: 'Everything a SQL cell can ask, of every kind of table, with an example of each.',
    load: () => import('#/notebooks/sql-cells.typerion.md?raw'),
    build: () => import('#/builds/sql-cells.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.diagrams,
    section: 'cells',
    title: 'Diagrams',
    summary: 'Everything a diagram can show, in Mermaid and Graphviz, with an example of each.',
    load: () => import('#/notebooks/diagrams.typerion.md?raw'),
    build: () => import('#/builds/diagrams.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.files,
    section: 'cells',
    title: 'Files',
    summary: "A reader's own file, read in the browser by each language's own tools.",
    load: () => import('#/notebooks/files.typerion.md?raw'),
    build: () => import('#/builds/files.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.charts,
    section: 'cells',
    title: 'Charts',
    summary: 'One pick across chart libraries and languages, with zoom, pan and 3D.',
    load: () => import('#/notebooks/charts.typerion.md?raw'),
    build: () => import('#/builds/charts.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.packages,
    section: 'packages',
    title: 'JavaScript packages',
    summary: 'Five kinds of JavaScript library a cell can import, from a 3D renderer to one with no types.',
    load: () => import('#/notebooks/packages.typerion.md?raw'),
    build: () => import('#/builds/packages.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.pythonPackages,
    section: 'packages',
    title: 'Python packages',
    summary: "Four kinds of Python package a cell can import, from Pyodide's build, PyPI, or nowhere.",
    load: () => import('#/notebooks/python-packages.typerion.md?raw'),
    build: () => import('#/builds/python-packages.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.rPackages,
    section: 'packages',
    title: 'R packages',
    summary: "Three kinds of R package a cell can load from webR's build of CRAN, from small to missing.",
    load: () => import('#/notebooks/r-packages.typerion.md?raw'),
    build: () => import('#/builds/r-packages.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.overTimeAndSpread,
    section: 'chart-types',
    title: 'Over time and spread',
    summary: 'Lines, calendars, histograms, violins, scatters, contours and hexbins, in every language.',
    load: () => import('#/notebooks/over-time-and-spread.typerion.md?raw'),
    build: () => import('#/builds/over-time-and-spread.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.comparing,
    section: 'chart-types',
    title: 'Comparing',
    summary: 'Bars, small multiples, and ranked and diverging bars, in every language.',
    load: () => import('#/notebooks/comparing.typerion.md?raw'),
    build: () => import('#/builds/comparing.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.partsAndFlows,
    section: 'chart-types',
    title: 'Parts and flows',
    summary:
      'Donuts, waffles, treemaps, sunbursts, waterfalls, trees, funnels and Sankeys, in every language.',
    load: () => import('#/notebooks/parts-and-flows.typerion.md?raw'),
    build: () => import('#/builds/parts-and-flows.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.maps,
    section: 'chart-types',
    title: 'Maps',
    summary: "Each country's population on a map, in Vega-Lite, Altair and ggplot2, picked and queried.",
    load: () => import('#/notebooks/maps.typerion.md?raw'),
    build: () => import('#/builds/maps.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.stars,
    section: 'articles',
    title: 'The colors of stars',
    summary: "Light from heat, and why a star's color is its temperature.",
    load: () => import('#/notebooks/stars.typerion.md?raw'),
    build: () => import('#/builds/stars.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.orbits,
    section: 'articles',
    title: 'Orbits',
    summary: "Kepler's three laws, and how the planets move around the Sun.",
    load: () => import('#/notebooks/orbits.typerion.md?raw'),
    build: () => import('#/builds/orbits.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.sailing,
    section: 'articles',
    title: 'Sailing upwind',
    summary: 'Sails and keels, and how a boat makes its way against the wind.',
    load: () => import('#/notebooks/sailing.typerion.md?raw'),
    build: () => import('#/builds/sailing.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.phyllotaxis,
    section: 'articles',
    title: 'Phyllotaxis',
    summary: 'The golden angle, and why sunflower seeds spiral.',
    load: () => import('#/notebooks/phyllotaxis.typerion.md?raw'),
    build: () => import('#/builds/phyllotaxis.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.exoplanets,
    section: 'articles',
    title: 'Exoplanets',
    summary: 'The planets of other stars, read with Polars and DuckDB, and where water could be liquid.',
    load: () => import('#/notebooks/exoplanets.typerion.md?raw'),
    build: () => import('#/builds/exoplanets.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.forecast,
    section: 'articles',
    title: 'Live earthquakes',
    summary: "The past day's earthquakes, fetched from USGS, checked, tabulated and charted.",
    load: () => import('#/notebooks/forecast.typerion.md?raw'),
    build: () => import('#/builds/forecast.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.frameworks,
    section: 'web',
    title: 'Web UI frameworks',
    summary: 'React, Vue, Solid and lit-html, beside the plain DOM, all following one slider.',
    load: () => import('#/notebooks/frameworks.typerion.md?raw'),
    build: () => import('#/builds/frameworks.build.json?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.graphics,
    section: 'web',
    title: 'Web graphics',
    summary: 'Four ways to draw in a browser: Canvas 2D, SVG, PixiJS, and three.js.',
    load: () => import('#/notebooks/graphics.typerion.md?raw'),
    build: () => import('#/builds/graphics.build.json?raw')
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

const BUILD_BY_ADDRESS: ReadonlyMap<string, () => Promise<{readonly default: string}>> = new Map(
  NOTEBOOKS.map(notebook => [`${notebook.workspace}/${notebook.name}`, notebook.build])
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

/**
 * The reader build of the library notebook at `<workspace>/<name>`, as stored, beside the notebook text
 * it must be read against, or `undefined` for an address the library doesn't hold. Read it with
 * `readReaderBuild`, which answers a build of other text, or of another shape, as one it can't read.
 * @sideEffect Loads the build and the notebook's source.
 */
export async function readLibraryBuild(
  workspace: string,
  name: string
): Promise<{readonly stored: unknown; readonly text: string} | undefined> {
  const address = `${workspace}/${name}`;
  const loadBuild = BUILD_BY_ADDRESS.get(address);
  const loadText = LOAD_BY_ADDRESS.get(address);
  if (loadBuild === undefined || loadText === undefined) {
    return undefined;
  }
  const [{default: build}, {default: text}] = await Promise.all([loadBuild(), loadText()]);
  return {stored: JSON.parse(build) as unknown, text};
}

/*
 * Helpers.
 */

/** Section by section, keeping each section's own order. */
function orderBySection(nodes: readonly LibraryNode[]): readonly LibraryNode[] {
  return SECTIONS.flatMap(({section}) => nodes.filter(node => node.section === section));
}
