import type {Cell} from '@typerionlabs/format';
import type {RunCell} from '@typerionlabs/runtime';

import {listCellReads} from '#/runHolds.ts';
import {describeChangedResult} from '#/runStates.ts';
import type {NotebookRun} from '#/runStates.ts';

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
export function prepareResultInputs(cells: readonly RunCell[], sources: readonly Cell[]): ResultInputs {
  return {
    sources: readResultSources(sources),
    imports: new Map(cells.map(cell => [cell.name, listCellReads(cell)]))
  };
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
