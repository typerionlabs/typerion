/// <reference types="./notebookImports.d.ts" />

import {computePublishedNotebookHash} from '@typerionlabs/format';
import type {PublishedNotebookSnapshot} from '@typerionlabs/format';

/*
 * Constants.
 */

/**
 * The library's notebooks, by the address another notebook imports each one by. Each loads only when
 * a notebook imports it, so a page that never does stays light.
 */
const LOAD_BY_ADDRESS: ReadonlyMap<string, () => Promise<{readonly default: string}>> = new Map([
  ['examples/stars', () => import('#/notebooks/stars.typerion.md?raw')]
]);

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
