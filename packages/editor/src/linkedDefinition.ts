import type {Cell} from '@typerionlabs/format';
import {
  findExportsCell,
  findPythonExportName,
  findShareDefinition,
  listLuaExportPositions,
  listNativeImportedNames,
  listPythonExports,
  listRExportPositions,
  listTypeScriptShares
} from '@typerionlabs/format/cells';

/*
 * Types.
 */

/** Where a notebook defines a name: the cell, the name's span in its source, and that span's line from 1. */
export type DefinitionPlace = {
  readonly cellName: string;
  readonly from: number;
  readonly to: number;
  readonly line: number;
};

/** A cell as much as finding a definition reads of it. */
export type DefinitionCell = Pick<Cell, 'name' | 'language' | 'source'>;

/** Where a cell's share of a name comes from: written in the cell, or taken from another cell by name. */
type Share =
  | {readonly kind: 'written'; readonly from: number; readonly to: number}
  | {readonly kind: 'imported'; readonly specifier: string; readonly name: string};

/*
 * Constants.
 */

const CELL_PREFIX = 'cell:';

/** A whole cell shares what it holds, as a data or SQL cell does, so its definition is its start. */
const WHOLE_CELL: readonly Share[] = [{kind: 'written', from: 0, to: 0}];

/** An alias after a Python import's name, as ` as total` in `from cell.sums import count as total`. */
const PYTHON_ALIAS = /^\s+as\s+([A-Za-z_]\w*)/;

/*
 * Helpers.
 */

/**
 * Where a notebook defines `name`, as another notebook that imports it reads it: the exports cell's
 * share of it, followed through each `cell:` import to the cell that writes it. `undefined` when the
 * notebook shares no such name.
 */
export async function findDefinitionPlace(
  cells: readonly DefinitionCell[],
  name: string
): Promise<DefinitionPlace | undefined> {
  const exportsCell = findExportsCell(cells);
  return exportsCell === undefined ? undefined : followShare(cells, exportsCell, name, new Set());
}

async function followShare(
  cells: readonly DefinitionCell[],
  cell: DefinitionCell,
  name: string,
  followed: Set<string>
): Promise<DefinitionPlace | undefined> {
  // An import cycle, which the checker refuses, would otherwise never end.
  const key = `${cell.name}\n${name}`;
  if (followed.has(key)) {
    return undefined;
  }
  followed.add(key);
  for (const share of await listShares(cell, name)) {
    if (share.kind === 'written') {
      return computePlace(cell, share);
    }
    const owner = findImportedCell(cells, share.specifier);
    const place = owner === undefined ? undefined : await followShare(cells, owner, share.name, followed);
    if (place !== undefined) {
      return place;
    }
  }
  return undefined;
}

async function listShares(cell: DefinitionCell, name: string): Promise<readonly Share[]> {
  switch (cell.language) {
    case 'ts':
      return listTypeScriptShares(cell.source, name);
    case 'py':
      return listPythonShares(cell.source, name);
    case 'lua':
      return listWrittenShare((await listLuaExportPositions(cell.source)).find(entry => entry.name === name));
    case 'r':
      return listWrittenShare(listRExportPositions(cell.source).get(name));
    case 'data':
    case 'sql':
      return WHOLE_CELL;
    case 'md':
      return [];
    default: {
      const unreachable: never = cell.language;
      return unreachable;
    }
  }
}

function listWrittenShare(span: {readonly from: number; readonly to: number} | undefined): readonly Share[] {
  return span === undefined ? [] : [{kind: 'written', from: span.from, to: span.to}];
}

/**
 * A Python cell's share of a name its `__all__` lists: an import from another cell, the cell's own
 * definition, or the list itself.
 */
function listPythonShares(source: string, name: string): readonly Share[] {
  if (!listPythonExports(source).includes(name)) {
    return [];
  }
  const imported = listNativeImportedNames(source, 'python').find(
    entry =>
      entry.specifier.startsWith(CELL_PREFIX) &&
      (PYTHON_ALIAS.exec(source.slice(entry.to))?.[1] ?? entry.name) === name
  );
  if (imported !== undefined) {
    return [{kind: 'imported', specifier: imported.specifier, name: imported.name}];
  }
  const written = findShareDefinition(source, name) ?? findPythonExportName(source, name);
  return written === undefined ? WHOLE_CELL : [{kind: 'written', ...written}];
}

/** The cell a `cell:` specifier names. Python spells a cell's dashes as underscores, so either matches. */
function findImportedCell(cells: readonly DefinitionCell[], specifier: string): DefinitionCell | undefined {
  if (!specifier.startsWith(CELL_PREFIX)) {
    return undefined;
  }
  const module = specifier.slice(CELL_PREFIX.length).replaceAll('-', '_');
  return cells.find(cell => cell.name.replaceAll('-', '_') === module);
}

function computePlace(
  cell: DefinitionCell,
  {from, to}: {readonly from: number; readonly to: number}
): DefinitionPlace {
  return {cellName: cell.name, from, to, line: cell.source.slice(0, from).split('\n').length};
}
