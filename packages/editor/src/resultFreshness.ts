import type {Cell} from '@typerionlabs/format';
import {isDataCell} from '@typerionlabs/format/languages';
import type {RunCell} from '@typerionlabs/runtime';

import {listCellReads} from '#/runHolds.ts';
import type {CellRun, NotebookRun} from '#/runStates.ts';

/*
 * Types.
 */

/** Immutable inputs shared by the results of one admitted program. */
export type ResultInputs = {
  readonly sources: ReadonlyMap<string, string>;
  readonly imports: ReadonlyMap<string, readonly string[]>;
  /** Keeps source comparison in the editor that captured these inputs. */
  readonly describeChanged: (
    name: string,
    inputs: ResultInputs,
    sources: ReadonlyMap<string, string>
  ) => CellRun['outdated'];
};

/*
 * Helpers.
 */

/** Tracks source changes against each shown result's own inputs, including deleted producers. */
export function trackResultSources(run: NotebookRun, cells: readonly Cell[]): NotebookRun {
  const sources = readResultSources(cells);
  if (checkAreSameSources(run.resultSources, sources)) {
    return run;
  }
  const changed = new Map(run.cells);
  for (const [name, cell] of run.cells) {
    const outdated = describeChangedResult(name, cell.resultInputs, sources);
    const runningOutdated = describeRunningResult(run, name, cell, sources);
    if (
      !checkAreSameChanges(outdated, cell.outdated) ||
      !checkAreSameChanges(runningOutdated, cell.runningOutdated)
    ) {
      changed.set(name, {...cell, outdated, runningOutdated});
    }
  }
  return {...run, cells: changed, resultSources: sources};
}

/**
 * A rename rewrote `names`' references to the cell it renamed, which still resolve to the same values,
 * so each result reads their rewritten source as the one it ran.
 */
export function adoptRewrittenSources(
  run: NotebookRun,
  cells: readonly Cell[],
  names: readonly string[]
): NotebookRun {
  const sources = readResultSources(cells);
  const adopted = new Map<ResultInputs, ResultInputs>();
  const adopt = (inputs: ResultInputs): ResultInputs => {
    const known = adopted.get(inputs);
    if (known !== undefined) {
      return known;
    }
    const rewritten = new Map(inputs.sources);
    for (const name of names) {
      const source = sources.get(name);
      if (rewritten.has(name) && source !== undefined) {
        rewritten.set(name, source);
      }
    }
    const next = {...inputs, sources: rewritten};
    adopted.set(inputs, next);
    return next;
  };
  const changed = new Map(
    [...run.cells].map(([name, cell]) => {
      if (cell.resultInputs === undefined) {
        return [name, cell] as const;
      }
      const resultInputs = adopt(cell.resultInputs);
      return [
        name,
        {...cell, resultInputs, outdated: describeChangedResult(name, resultInputs, sources)}
      ] as const;
    })
  );
  const resultInputsByRun = new Map(
    [...run.resultInputsByRun].map(([runId, inputs]) => [runId, adopt(inputs)] as const)
  );
  return {...run, cells: changed, resultSources: sources, resultInputsByRun};
}

/** Captures the checked program, not edits made while its check or execution was pending. */
export async function prepareResultInputs(
  cells: readonly RunCell[],
  sources: readonly Cell[]
): Promise<ResultInputs> {
  return {
    sources: readResultSources(sources),
    imports: new Map(
      await Promise.all(cells.map(async cell => [cell.name, await listCellReads(cell)] as const))
    ),
    describeChanged: describeChangedResult
  };
}

/**
 * `run` with each carried result, which no run of this editor made, reading `inputs`' imports against the
 * `carriedSources` it was carried with, so an edit marks it as it marks a result this editor made.
 */
export function adoptCarriedInputs(
  run: NotebookRun,
  inputs: ResultInputs,
  carriedSources: ReadonlyMap<string, string> | undefined
): NotebookRun {
  if (carriedSources === undefined) {
    return run;
  }
  const carried: ResultInputs = {...inputs, sources: carriedSources};
  let adopted: Map<string, CellRun> | undefined;
  for (const [name, cell] of run.cells) {
    if (cell.hasRecordedResult && cell.resultInputs === undefined) {
      const outdated = describeChangedResult(name, carried, inputs.sources);
      (adopted ??= new Map(run.cells)).set(name, {...cell, resultInputs: carried, outdated});
    }
  }
  return adopted === undefined ? run : {...run, cells: adopted};
}

/** Each cell's result source: what, when it differs, makes a result made from it out of date. */
export function readResultSources(cells: readonly Cell[]): ReadonlyMap<string, string> {
  return new Map(
    cells.map(cell => {
      const data = isDataCell(cell) ? [cell.key, cell.set, cell.types] : undefined;
      return [cell.name, JSON.stringify([cell.language, cell.source, cell.shell, data])];
    })
  );
}

/** Whether two notebooks' result sources name the same cells with the same sources. */
export function checkAreSameSources(
  left: ReadonlyMap<string, string>,
  right: ReadonlyMap<string, string>
): boolean {
  return left.size === right.size && [...left].every(([name, source]) => right.get(name) === source);
}

/** Whether two changed-input lists name the same cells, in the same order, the same way. */
export function checkAreSameChanges(left: CellRun['outdated'], right: CellRun['outdated']): boolean {
  if (left === right) {
    return true;
  }
  if (left === undefined || right === undefined || left === 'code' || right === 'code') {
    return false;
  }
  return (
    left.length === right.length &&
    left.every((input, index) => input.name === right[index]!.name && input.kind === right[index]!.kind)
  );
}

/** An edit during a run changes what that run's result will be outdated by. */
function describeRunningResult(
  run: NotebookRun,
  name: string,
  cell: CellRun,
  sources: ReadonlyMap<string, string>
): CellRun['outdated'] {
  if (cell.status !== 'running' || cell.loadingRunId === undefined) {
    return cell.runningOutdated;
  }
  return describeChangedResult(
    name,
    run.resultInputsByRun.get(cell.loadingRunId) ?? cell.resultInputs,
    sources
  );
}

function describeChangedResult(
  name: string,
  inputs: ResultInputs | undefined,
  sources: ReadonlyMap<string, string>
): CellRun['outdated'] {
  if (inputs === undefined) {
    return undefined;
  }
  if (inputs.sources.get(name) !== sources.get(name)) {
    return 'code';
  }
  const visited = new Set<string>();
  const pending = [name];
  while (pending.length > 0) {
    const input = pending.pop();
    if (input === undefined || visited.has(input)) {
      continue;
    }
    visited.add(input);
    pending.push(...(inputs.imports.get(input) ?? []));
  }
  const changed = [...inputs.sources.keys()]
    .filter(input => visited.has(input) && inputs.sources.get(input) !== sources.get(input))
    .map(input => ({name: input, kind: sources.has(input) ? ('changed' as const) : ('removed' as const)}));
  return changed.length === 0 ? undefined : changed;
}
