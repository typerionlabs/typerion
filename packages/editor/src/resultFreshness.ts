import type {Cell} from '@typerionlabs/format';

import type {CellRun, NotebookRun} from '#/runStates.ts';

/*
 * Types.
 */

/** Immutable inputs shared by the results of one admitted program. */
export type ResultInputs = {
  readonly sources: ReadonlyMap<string, string>;
  readonly imports: ReadonlyMap<string, readonly string[]>;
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
    if (outdated !== cell.outdated) {
      changed.set(name, {...cell, outdated});
    }
  }
  return {...run, cells: changed, resultSources: sources};
}

/** Captures the checked program, not edits made while its check or execution was pending. */
export function prepareResultInputs(
  run: NotebookRun,
  runId: number,
  imports: ReadonlyMap<string, readonly string[]> | undefined,
  sources: readonly Cell[] | undefined
): NotebookRun {
  if (sources === undefined || imports === undefined) {
    return run;
  }
  const inputs = {
    sources: readResultSources(sources),
    imports
  };
  return {...run, resultInputsByRun: new Map(run.resultInputsByRun).set(runId, inputs)};
}

/** A successful body owns its captured inputs. A later edit remains out of date. */
export function completeResultInputs(run: NotebookRun, runId: number, name: string, cell: CellRun): CellRun {
  const resultInputs = run.resultInputsByRun.get(runId) ?? cell.resultInputs;
  if (resultInputs === undefined) {
    return cell;
  }
  return {...cell, resultInputs, outdated: describeChangedResult(name, resultInputs, run.resultSources)};
}

function describeChangedResult(
  name: string,
  inputs: ResultInputs | undefined,
  sources: ReadonlyMap<string, string>
): string | undefined {
  if (inputs === undefined) {
    return undefined;
  }
  const visited = new Set<string>();
  const pending = [name];
  while (pending.length > 0) {
    const input = pending.pop();
    if (input === undefined || visited.has(input)) {
      continue;
    }
    visited.add(input);
    if (inputs.sources.get(input) === sources.get(input)) {
      pending.push(...(inputs.imports.get(input) ?? []));
      continue;
    }
    if (!sources.has(input)) {
      return `${input} was deleted`;
    }
    return input === name ? 'Source changed since this ran' : `${input} changed since this ran`;
  }
  return undefined;
}

function readResultSources(cells: readonly Cell[]): ReadonlyMap<string, string> {
  return new Map(
    cells.map(cell => {
      const data = cell.language === 'data' ? [cell.key, cell.set, cell.types] : undefined;
      return [cell.name, JSON.stringify([cell.language, cell.source, cell.shell, data])];
    })
  );
}

function checkAreSameSources(left: ReadonlyMap<string, string>, right: ReadonlyMap<string, string>): boolean {
  return left.size === right.size && [...left].every(([name, source]) => right.get(name) === source);
}
