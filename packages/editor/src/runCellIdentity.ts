import type {ResultInputs} from '#/resultFreshness.ts';
import type {CellRun, NotebookRun} from '#/runStates.ts';

/*
 * Types.
 */

type RunSignatures =
  NotebookRun['signaturesByRun'] extends ReadonlyMap<number, infer Signatures> ? Signatures : never;

/*
 * Helpers.
 */

/**
 * A renamed cell keeps its displayed run and pending controls until its next run replaces them. Its
 * result stays current, since a name is not part of what a cell computes.
 */
export function moveRunCellName(run: NotebookRun, from: string, to: string): NotebookRun {
  const movedInputs = new Map<ResultInputs, ResultInputs>();
  const moveInputs = (cell: CellRun): CellRun => {
    const inputs = cell.resultInputs;
    if (inputs === undefined || !inputs.sources.has(from)) {
      return cell;
    }
    const moved = movedInputs.get(inputs) ?? moveResultInputs(inputs, from, to);
    movedInputs.set(inputs, moved);
    return {...cell, resultInputs: moved};
  };
  const cells = new Map(
    [...moveKey(run.cells, from, to)].map(([name, cell]) => [name, moveInputs(cell)] as const)
  );
  const prefix = `${from}#`;
  const rename = (key: string): string =>
    key.startsWith(prefix) ? `${to}#${key.slice(prefix.length)}` : key;
  const sent = new Map([...run.sent].map(([key, value]) => [rename(key), value] as const));
  const unsent = new Set([...run.unsent].map(rename));
  const preparing = movePreparingName(run, from, to);
  const resultSources = moveKey(run.resultSources, from, to);
  return {...forgetRunSignatures(run, [from, to]), cells, sent, unsent, preparing, resultSources};
}

/** A deleted cell leaves no output or pending reader move for a later reuse of its name. */
export function removeRunCell(run: NotebookRun, cellName: string): NotebookRun {
  const cells = new Map(run.cells);
  cells.delete(cellName);
  const prefix = `${cellName}#`;
  const sent = new Map([...run.sent].filter(([key]) => !key.startsWith(prefix)));
  const unsent = new Set([...run.unsent].filter(key => !key.startsWith(prefix)));
  const preparing = movePreparingName(run, cellName, undefined);
  return {...forgetRunSignatures(run, [cellName]), cells, sent, unsent, preparing};
}

function movePreparingName(run: NotebookRun, from: string, to: string | undefined): NotebookRun['preparing'] {
  const preparing = new Map(run.preparing);
  for (const [request, names] of preparing) {
    if (!names.has(from)) {
      continue;
    }
    const moved = new Set(names);
    moved.delete(from);
    if (to !== undefined) {
      moved.add(to);
    }
    preparing.set(request, moved);
  }
  return preparing;
}

/** Retiring an identity prevents its successful or queued inputs from reaching a reused name. */
function forgetRunSignatures(run: NotebookRun, names: readonly string[]): NotebookRun {
  const lastRunSignatureByCell = new Map(run.lastRunSignatureByCell);
  const signaturesByRun = new Map<number, RunSignatures>();
  for (const name of names) {
    lastRunSignatureByCell.delete(name);
  }
  for (const [runId, signatures] of run.signaturesByRun) {
    const byCell = new Map(signatures.byCell);
    const queued = new Set(signatures.queued);
    for (const name of names) {
      byCell.delete(name);
      queued.delete(name);
    }
    signaturesByRun.set(runId, {byCell, queued});
  }
  return {...run, lastRunSignatureByCell, signaturesByRun};
}

/** Shared inputs keep one moved copy, so every result they back still compares against the same map. */
function moveResultInputs(inputs: ResultInputs, from: string, to: string): ResultInputs {
  const imports = new Map(
    [...moveKey(inputs.imports, from, to)].map(
      ([name, read]) => [name, read.map(input => (input === from ? to : input))] as const
    )
  );
  return {...inputs, sources: moveKey(inputs.sources, from, to), imports};
}

function moveKey<T>(map: ReadonlyMap<string, T>, from: string, to: string): ReadonlyMap<string, T> {
  if (!map.has(from)) {
    return map;
  }
  const moved = new Map(map);
  moved.delete(from);
  return moved.set(to, map.get(from) as T);
}
