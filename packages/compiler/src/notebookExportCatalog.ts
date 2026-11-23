import type {Cell} from '@typerionlabs/format';
import {readPythonExports, listRExports} from '@typerionlabs/format/cells';

import type {EmittedModule} from '#/emittedJavaScript.ts';
import type {PreparedNotebookImports} from '#/notebookImportBuild.ts';
import type {BuiltNotebook, ValueExports} from '#/types/compile.ts';

/*
 * Types.
 */

type CatalogInput = {
  readonly names: readonly string[];
  readonly stars: readonly string[];
};

type StarCandidate = {count: number; partialCount: number};

/*
 * Constants.
 */

const UNKNOWN: ValueExports = {names: [], completeness: 'partial'};

/**
 * Catalogs known value exports for root cells and dependency modules.
 * A partial catalog does not establish that an unlisted name is absent.
 */
export function computeNotebookExportCatalog(
  cells: readonly Cell[],
  rootModules: ReadonlyMap<string, EmittedModule | undefined>,
  dependencyModules: ReadonlyMap<string, EmittedModule | undefined>,
  owners: readonly Pick<PreparedNotebookImports['nodes'][number], 'node' | 'modules'>[]
): {
  readonly cells: BuiltNotebook['valueExportsByCell'];
  readonly modules: NonNullable<BuiltNotebook['dependencies']>['valueExportsByModule'];
} {
  const inputs = new Map<string, CatalogInput | undefined>();
  const nonCodeModules = new Set<string>();
  for (const [specifier, module] of dependencyModules) {
    inputs.set(
      specifier,
      module === undefined ? undefined : {names: module.exportNames, stars: module.exportAllSpecifiers}
    );
  }
  for (const cell of cells) {
    if (cell.language !== 'md') {
      inputs.set(`cell:${cell.name}`, readCellInput(cell, rootModules.get(cell.name)));
    }
  }
  for (const owner of owners) {
    const byName = new Map(owner.node.notebook.cells.map(cell => [cell.name, cell]));
    for (const module of owner.modules) {
      const cell = byName.get(module.cell);
      if (cell?.language === 'md') {
        nonCodeModules.add(module.specifier);
        inputs.delete(module.specifier);
      } else if (cell !== undefined && dependencyModules.has(module.specifier)) {
        inputs.set(module.specifier, readCellInput(cell, dependencyModules.get(module.specifier)));
      }
    }
  }

  const resolved = new Map<string, ValueExports>();
  const visiting = new Set<string>();
  function resolve(specifier: string): ValueExports {
    const cached = resolved.get(specifier);
    if (cached !== undefined) {
      return cached;
    }
    const input = inputs.get(specifier);
    if (input === undefined || visiting.has(specifier)) {
      return UNKNOWN;
    }
    visiting.add(specifier);
    const result = mergeValueExports(input.names, input.stars, resolve);
    visiting.delete(specifier);
    resolved.set(specifier, result);
    return result;
  }

  return {
    cells: new Map(
      cells.filter(cell => cell.language !== 'md').map(cell => [cell.name, resolve(`cell:${cell.name}`)])
    ),
    modules: new Map(
      [...dependencyModules.keys()]
        .filter(specifier => !nonCodeModules.has(specifier))
        .map(specifier => [specifier, resolve(specifier)])
    )
  };
}

/*
 * Helpers.
 */

function mergeValueExports(
  directNames: readonly string[],
  stars: readonly string[],
  resolve: (specifier: string) => ValueExports
): ValueExports {
  const direct = new Set(directNames);
  if (stars.length === 0) {
    return {names: [...direct], completeness: 'complete'};
  }
  const candidates = new Map<string, StarCandidate>();
  let partialCount = 0;
  let completeness: ValueExports['completeness'] = 'complete';
  for (const star of new Set(stars)) {
    const child = resolve(star);
    const isPartial = child.completeness === 'partial';
    partialCount += Number(isPartial);
    if (isPartial) {
      completeness = 'partial';
    }
    for (const name of child.names) {
      if (name === 'default' || direct.has(name)) {
        continue;
      }
      const candidate = candidates.get(name);
      if (candidate === undefined) {
        candidates.set(name, {count: 1, partialCount: Number(isPartial)});
      } else {
        candidate.count += 1;
        candidate.partialCount += Number(isPartial);
        completeness = 'partial';
      }
    }
  }
  return finishValueExports(direct, candidates, partialCount, completeness);
}

function finishValueExports(
  direct: ReadonlySet<string>,
  candidates: ReadonlyMap<string, StarCandidate>,
  partialCount: number,
  completeness: ValueExports['completeness']
): ValueExports {
  const names = [...direct];
  for (const [name, candidate] of candidates) {
    if (candidate.count === 1 && candidate.partialCount === partialCount) {
      names.push(name);
    }
  }
  return {
    names,
    completeness
  };
}

function readCellInput(cell: Cell, module: EmittedModule | undefined): CatalogInput | undefined {
  if (cell.language === 'py') {
    const exports = readPythonExports(cell.source);
    return exports.isDynamic ? undefined : {names: exports.names, stars: []};
  }
  if (cell.language === 'r') {
    return {names: listRExports(cell.source), stars: []};
  }
  return module === undefined ? undefined : {names: module.exportNames, stars: module.exportAllSpecifiers};
}
