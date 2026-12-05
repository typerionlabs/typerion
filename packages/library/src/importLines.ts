/*
 * The line that imports what a library notebook or set of constants shares, read from the notebook's
 * exports cell and its build, so the line names exactly what an importer gets.
 */

import {readNotebookFile} from '@typerionlabs/format';
import type {Cell} from '@typerionlabs/format';
import {
  findExportsCell,
  LANGUAGE_SYNTAX,
  listSharedTypeNames,
  listTypeScriptExportPositions,
  writeImportLine
} from '@typerionlabs/format/cells';
import {isWorkerCell} from '@typerionlabs/format/languages';
import * as v from 'valibot';

import {readLibraryBuild} from '#/builds.ts';
import {readConstantsSet} from '#/catalog.ts';

/*
 * Schemas.
 */

/**
 * The part of a stored build this reads: the notebook it built and each cell's built module, which a
 * native cell has none of.
 */
const BuiltCellsSchema = v.looseObject({
  notebook: v.string(),
  program: v.looseObject({
    cells: v.array(v.looseObject({name: v.string(), javascript: v.optional(v.string())}))
  })
});

/*
 * Inferred types.
 */

type BuiltCells = v.InferOutput<typeof BuiltCellsSchema>;

type StoredBuild = {readonly stored: unknown; readonly text: string};

/*
 * Helpers.
 */

/**
 * The line that imports everything the library's notebook or set of constants at `<workspace>/<name>`
 * shares, in its exports cell's language, or `undefined` for one that shares nothing or an address the
 * library lacks. A TypeScript cell's `export *` passes on names this can't list, so none of the
 * library's exports cells uses one.
 * @throws When the notebook's build isn't of its text, so its exports can't be read.
 * @sideEffect Loads the notebook's source and build.
 */
export async function readLibraryImportLine(workspace: string, name: string): Promise<string | undefined> {
  const specifier = `typerion:${workspace}/${name}`;
  const set = readConstantsSet(workspace, name);
  if (set !== undefined) {
    return writeImportLine(specifier, 'ts', {
      values: set.constants.map(constant => constant.name),
      types: []
    });
  }
  const build = await readLibraryBuild(workspace, name);
  if (build === undefined) {
    return undefined;
  }
  const {notebook} = readNotebookFile(build.text);
  if (notebook === undefined) {
    throw new Error(`The library notebook ${specifier} doesn't read.`);
  }
  const cell = findExportsCell(notebook.cells);
  if (cell === undefined) {
    return undefined;
  }
  const shares = {values: await listValueExports(cell, build, specifier), types: listSharedTypeNames(cell)};
  if (shares.values.length === 0 && shares.types.length === 0) {
    return undefined;
  }
  return writeImportLine(specifier, cell.language, shares);
}

/** A native cell names its exports in its source. Any other cell's are what its built module exports. */
async function listValueExports(
  cell: Cell,
  build: StoredBuild,
  specifier: string
): Promise<readonly string[]> {
  if (isWorkerCell(cell)) {
    return (await LANGUAGE_SYNTAX[cell.language].listValueExports?.(cell.source)) ?? [];
  }
  const javascript = readBuiltCells(build, specifier).program.cells.find(
    entry => entry.name === cell.name
  )?.javascript;
  const names = javascript === undefined ? undefined : listTypeScriptExportPositions(javascript);
  if (names === undefined) {
    throw new Error(`The build of ${specifier} has no module for its exports cell "${cell.name}".`);
  }
  return [...names.keys()];
}

function readBuiltCells(build: StoredBuild, specifier: string): BuiltCells {
  const parsed = v.safeParse(BuiltCellsSchema, build.stored);
  if (!parsed.success || parsed.output.notebook !== build.text) {
    throw new Error(`The library notebook ${specifier} has no build of its text. Rebuild the library.`);
  }
  return parsed.output;
}
