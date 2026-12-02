/// <reference types="./notebookImports.d.ts" />

import type {PublishedNotebookSnapshot} from '@typerionlabs/format';

import {CONSTANTS_SETS} from '#/catalog.ts';
import {CATALOG_ADDRESSES} from '#/catalogAddresses.ts';
import type {LibraryNode, LibrarySection} from '#/types/nodes.ts';

/*
 * Constants.
 */

/** Every front-page section in its order, with its heading, before the ones without an entry are left out. */
const SECTIONS: readonly {readonly section: LibrarySection; readonly heading: string}[] = [
  {section: 'articles', heading: 'Articles'},
  {section: 'start', heading: 'Start here'},
  {section: 'cells', heading: 'Cells'},
  {section: 'packages', heading: 'Packages'},
  {section: 'chart-types', heading: 'Chart types'},
  {section: 'web', heading: 'Web'},
  {section: 'constants', heading: 'Constants'}
];

/**
 * The library's notebooks, each with what the front page says of it and how its source loads. A source
 * loads only when a notebook imports it, so a page that imports none stays light, which is why the title
 * and summary are written here as well as in the file.
 */
const NOTEBOOKS: readonly (LibraryNode & {
  readonly load: () => Promise<{readonly default: string}>;
})[] = [
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.typescriptImports,
    section: 'start',
    title: 'TypeScript imports',
    summary: 'A gauge, a clock and charts that share TypeScript values across cells and notebooks.',
    load: () => import('#/notebooks/typescript-imports.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.pythonImports,
    section: 'start',
    title: 'Python imports',
    summary: 'Roll a die, plot a week and share Python values with TypeScript.',
    load: () => import('#/notebooks/python-imports.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.rImports,
    section: 'start',
    title: 'R imports',
    summary: 'Fit a model in R and use it in another cell, with controls and charts.',
    load: () => import('#/notebooks/r-imports.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.textCells,
    section: 'cells',
    title: 'Text cells',
    summary: 'Show a slider’s values in Markdown text and formulas, with sources and notes.',
    load: () => import('#/notebooks/text-cells.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.dataCells,
    section: 'cells',
    title: 'Data cells',
    summary: 'A planet table shared by TypeScript, Python, R and SQL.',
    load: () => import('#/notebooks/data-cells.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.sqlCells,
    section: 'cells',
    title: 'SQL cells',
    summary: 'Query mission tables and filter them with controls or a chart.',
    load: () => import('#/notebooks/sql-cells.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.diagrams,
    section: 'cells',
    title: 'Diagrams',
    summary: 'Mermaid and Graphviz diagrams with labels from a planet table.',
    load: () => import('#/notebooks/diagrams.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.files,
    section: 'cells',
    title: 'Your own files',
    summary: 'Read your own table, text or photo in the browser without uploading it.',
    load: () => import('#/notebooks/files.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.charts,
    section: 'cells',
    title: 'Charts',
    summary: 'Drag across a chart in one language to filter data in another.',
    load: () => import('#/notebooks/charts.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.packages,
    section: 'packages',
    title: 'JavaScript packages',
    summary: 'Hash text, turn a 3D cube and draw a live axis with npm packages.',
    load: () => import('#/notebooks/packages.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.pythonPackages,
    section: 'packages',
    title: 'Python packages',
    summary: 'Find Seattle’s wettest months and longest dry spell in 2025.',
    load: () => import('#/notebooks/python-packages.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.rPackages,
    section: 'packages',
    title: 'R packages',
    summary: 'Group Seattle’s 2025 weather by weekday and kind.',
    load: () => import('#/notebooks/r-packages.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.overTimeAndSpread,
    section: 'chart-types',
    title: 'Over time and spread',
    summary:
      'Choose charts for change over time, the spread of daily highs and relationships between measurements.',
    load: () => import('#/notebooks/over-time-and-spread.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.comparing,
    section: 'chart-types',
    title: 'Comparing',
    summary:
      'Compare weather counts, rank months by precipitation and show differences from the annual mean.',
    load: () => import('#/notebooks/comparing.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.partsAndFlows,
    section: 'chart-types',
    title: 'Parts and flows',
    summary: 'Choose charts for shares, nested groups, monthly changes and flows between categories.',
    load: () => import('#/notebooks/parts-and-flows.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.maps,
    section: 'chart-types',
    title: 'Maps',
    summary: 'Pick places on three maps to compare their population estimates in a table.',
    load: () => import('#/notebooks/maps.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.stars,
    section: 'articles',
    title: 'The colors of stars',
    summary:
      'How surface temperature shapes starlight, and why stars with similar colors can differ in brightness.',
    load: () => import('#/notebooks/stars.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.orbits,
    section: 'articles',
    title: 'Orbits',
    summary: "How an orbit's shape sets a planet's speed, and how its size sets the length of a year.",
    load: () => import('#/notebooks/orbits.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.sailing,
    section: 'articles',
    title: 'Sailing upwind',
    summary:
      'How a sail and keel turn wind into forward motion, and how a zigzag course reaches an upwind harbor.',
    load: () => import('#/notebooks/sailing.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.phyllotaxis,
    section: 'articles',
    title: 'Phyllotaxis',
    summary: 'How the angle between successive seeds changes a sunflower-like pattern in a geometric model.',
    load: () => import('#/notebooks/phyllotaxis.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.exoplanets,
    section: 'articles',
    title: 'Exoplanets',
    summary:
      'How planets beyond the Solar System are found, how their sizes compare, and what a simple temperature model can tell us.',
    load: () => import('#/notebooks/exoplanets.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.forecast,
    section: 'articles',
    title: 'Live earthquakes',
    summary: 'Compare the magnitudes, times and locations of earthquakes reported by USGS over the past day.',
    load: () => import('#/notebooks/forecast.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.checkout,
    section: 'articles',
    title: 'How long will I wait at the checkout?',
    summary: 'Drag the sliders, or change the code, and the answer follows.',
    load: () => import('#/notebooks/checkout.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.epicycles,
    section: 'articles',
    title: 'Draw a logo with spinning circles',
    summary: "How a Fourier sum turns a logo's outline into a chain of spinning circles.",
    load: () => import('#/notebooks/epicycles.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.frameworks,
    section: 'web',
    title: 'Web UI frameworks',
    summary: 'One slider and counter shared by React, the DOM, Vue, Solid and lit-html.',
    load: () => import('#/notebooks/frameworks.typerion.md?raw')
  },
  {
    kind: 'notebook',
    ...CATALOG_ADDRESSES.graphics,
    section: 'web',
    title: 'Web graphics',
    summary: 'One slider drives rings drawn with Canvas 2D, SVG, PixiJS and three.js.',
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
    section: 'constants',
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
  // The format loads with the notebook, never with the front page that lists the catalog.
  const [{default: source}, {computePublishedNotebookHash}] = await Promise.all([
    load(),
    import('@typerionlabs/format')
  ]);
  return {source, manifest: [], sha256: await computePublishedNotebookHash(source, [])};
}

/**
 * The text of the library notebook at `<workspace>/<name>`, or `undefined` for an address the library
 * doesn't hold.
 * @sideEffect Loads the notebook's source.
 */
export async function readLibraryNotebookText(workspace: string, name: string): Promise<string | undefined> {
  const load = LOAD_BY_ADDRESS.get(`${workspace}/${name}`);
  if (load === undefined) {
    return undefined;
  }
  const {default: text} = await load();
  return text;
}

/*
 * Helpers.
 */

/** Section by section, keeping each section's own order. */
function orderBySection(nodes: readonly LibraryNode[]): readonly LibraryNode[] {
  return SECTIONS.flatMap(({section}) => nodes.filter(node => node.section === section));
}
