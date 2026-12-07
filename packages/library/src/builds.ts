/*
 * The library's reader builds, which only a server reads to prepare an article. They sit apart from the
 * catalog a page loads, so no page's code reaches them. `tools/library-builds` writes them.
 */

import {CATALOG_ADDRESSES} from '#/catalogAddresses.ts';
import {readLibraryNotebookText} from '#/notebookCatalog.ts';

/*
 * Constants.
 */

const BUILD_BY_ADDRESS: ReadonlyMap<string, () => Promise<{readonly default: string}>> = new Map(
  (
    [
      [CATALOG_ADDRESSES.typescriptImports, () => import('#/builds/typescript-imports.build.json?raw')],
      [CATALOG_ADDRESSES.pythonImports, () => import('#/builds/python-imports.build.json?raw')],
      [CATALOG_ADDRESSES.rImports, () => import('#/builds/r-imports.build.json?raw')],
      [CATALOG_ADDRESSES.luaImports, () => import('#/builds/lua-imports.build.json?raw')],
      [CATALOG_ADDRESSES.textCells, () => import('#/builds/text-cells.build.json?raw')],
      [CATALOG_ADDRESSES.dataCells, () => import('#/builds/data-cells.build.json?raw')],
      [CATALOG_ADDRESSES.sqlCells, () => import('#/builds/sql-cells.build.json?raw')],
      [CATALOG_ADDRESSES.diagrams, () => import('#/builds/diagrams.build.json?raw')],
      [CATALOG_ADDRESSES.files, () => import('#/builds/files.build.json?raw')],
      [CATALOG_ADDRESSES.charts, () => import('#/builds/charts.build.json?raw')],
      [CATALOG_ADDRESSES.packages, () => import('#/builds/packages.build.json?raw')],
      [CATALOG_ADDRESSES.pythonPackages, () => import('#/builds/python-packages.build.json?raw')],
      [CATALOG_ADDRESSES.rPackages, () => import('#/builds/r-packages.build.json?raw')],
      [CATALOG_ADDRESSES.luaPackages, () => import('#/builds/lua-packages.build.json?raw')],
      [CATALOG_ADDRESSES.overTimeAndSpread, () => import('#/builds/over-time-and-spread.build.json?raw')],
      [CATALOG_ADDRESSES.comparing, () => import('#/builds/comparing.build.json?raw')],
      [CATALOG_ADDRESSES.partsAndFlows, () => import('#/builds/parts-and-flows.build.json?raw')],
      [CATALOG_ADDRESSES.maps, () => import('#/builds/maps.build.json?raw')],
      [CATALOG_ADDRESSES.epicycles, () => import('#/builds/epicycles.build.json?raw')],
      [CATALOG_ADDRESSES.rayTracer, () => import('#/builds/ray-tracer.build.json?raw')],
      [CATALOG_ADDRESSES.stars, () => import('#/builds/stars.build.json?raw')],
      [CATALOG_ADDRESSES.orbits, () => import('#/builds/orbits.build.json?raw')],
      [CATALOG_ADDRESSES.sailing, () => import('#/builds/sailing.build.json?raw')],
      [CATALOG_ADDRESSES.phyllotaxis, () => import('#/builds/phyllotaxis.build.json?raw')],
      [CATALOG_ADDRESSES.exoplanets, () => import('#/builds/exoplanets.build.json?raw')],
      [CATALOG_ADDRESSES.forecast, () => import('#/builds/forecast.build.json?raw')],
      [CATALOG_ADDRESSES.frameworks, () => import('#/builds/frameworks.build.json?raw')],
      [CATALOG_ADDRESSES.graphics, () => import('#/builds/graphics.build.json?raw')]
    ] as const
  ).map(([address, load]) => [`${address.workspace}/${address.name}`, load])
);

/*
 * Helpers.
 */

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
  const loadBuild = BUILD_BY_ADDRESS.get(`${workspace}/${name}`);
  if (loadBuild === undefined) {
    return undefined;
  }
  const [{default: build}, text] = await Promise.all([loadBuild(), readLibraryNotebookText(workspace, name)]);
  if (text === undefined) {
    return undefined;
  }
  return {stored: JSON.parse(build) as unknown, text};
}
