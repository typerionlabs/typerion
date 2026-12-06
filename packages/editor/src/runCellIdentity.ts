import type {ResultInputs} from '#/resultFreshness.ts';
import type {NotebookRun, RunSources} from '#/runStates.ts';

/*
 * Types.
 */

type RunSignatures =
  NotebookRun['signaturesByRun'] extends ReadonlyMap<number, infer Signatures> ? Signatures : never;

/*
 * Helpers.
 */

/**
 * A renamed cell keeps its displayed run and pending controls. Its result stays current, since a name
 * is not part of what a cell computes. A `rekeyed` cell keeps its run in the runtime too, so it keeps
 * what it last ran with. A `retired` one left the runtime, so its view gets a new frame.
 */
export function moveRunCellName(
  run: NotebookRun,
  from: string,
  to: string,
  identity: 'rekeyed' | 'retired'
): NotebookRun {
  const renamed = new Map<ResultInputs, ResultInputs>();
  const renameInputs = (inputs: ResultInputs): ResultInputs => {
    const known = renamed.get(inputs) ?? moveInputNames(inputs, from, to);
    renamed.set(inputs, known);
    return known;
  };
  const cells = new Map(
    [...moveKey(run.cells, from, to)].map(([name, cell]) => {
      const inputs = cell.resultInputs;
      const moved = inputs === undefined ? cell : {...cell, resultInputs: renameInputs(inputs)};
      const isRetired = identity === 'retired' && name === to;
      return [name, isRetired ? {...moved, viewIdentity: moved.viewIdentity + 1} : moved] as const;
    })
  );
  const prefix = `${from}#`;
  const rename = (key: string): string =>
    key.startsWith(prefix) ? `${to}#${key.slice(prefix.length)}` : key;
  const sent = new Map([...run.sent].map(([key, value]) => [rename(key), value] as const));
  const unsent = new Set([...run.unsent].map(rename));
  const preparing = movePreparingName(run, from, to);
  const resultSources = moveKey(run.resultSources, from, to);
  const signatures =
    identity === 'rekeyed' ? moveRunSignatures(run, from, to) : forgetRunSignatures(run, [from, to]);
  // A kept cell's runs still answer by their run's inputs and text, which now read the new name.
  const resultInputsByRun = new Map(
    [...run.resultInputsByRun].map(([runId, inputs]) => [runId, renameInputs(inputs)] as const)
  );
  const sourcesByRun = new Map(
    [...run.sourcesByRun].map(([runId, sources]) => [runId, moveKey(sources, from, to)] as const)
  );
  return {...signatures, cells, sent, unsent, preparing, resultSources, resultInputsByRun, sourcesByRun};
}

/** Cells whose result a rename kept take what they'd run with now as what they last ran with. */
export function adoptRunSignatures(
  run: NotebookRun,
  names: readonly string[],
  signatureByCell: ReadonlyMap<string, string>
): NotebookRun {
  const lastRunSignatureByCell = new Map(run.lastRunSignatureByCell);
  for (const name of names) {
    const signature = signatureByCell.get(name);
    if (signature !== undefined) {
      lastRunSignatureByCell.set(name, signature);
    }
  }
  return {...run, lastRunSignatureByCell};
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

/**
 * A text cell a rename rewrote shows the values its run gave, read by its rewritten expressions, which
 * stand in the same places as the ones that ran.
 */
export function adoptTextExpressions(run: NotebookRun, sources: RunSources): NotebookRun {
  const cells = new Map(
    [...run.cells].map(([name, cell]) => {
      const expressions = sources.get(name)?.expressions;
      if (expressions === undefined || cell.textSource?.expressions.length !== expressions.length) {
        return [name, cell] as const;
      }
      const text = cell.text === undefined ? undefined : {...cell.text, expressions};
      return [name, {...cell, textSource: {expressions}, text}] as const;
    })
  );
  const sourcesByRun = new Map(
    [...run.sourcesByRun].map(([runId, byCell]) => {
      const adopted = new Map(byCell);
      for (const [name, source] of sources) {
        if (byCell.get(name)?.expressions.length === source.expressions.length) {
          adopted.set(name, source);
        }
      }
      return [runId, adopted] as const;
    })
  );
  return {...run, cells, sourcesByRun};
}

function moveRunSignatures(run: NotebookRun, from: string, to: string): NotebookRun {
  const kept = forgetRunSignatures(run, [to]);
  const signaturesByRun = new Map(
    [...kept.signaturesByRun].map(([runId, {byCell, queued}]) => {
      const renamed = new Set([...queued].map(name => (name === from ? to : name)));
      return [runId, {byCell: moveKey(byCell, from, to), queued: renamed}] as const;
    })
  );
  return {...kept, lastRunSignatureByCell: moveKey(kept.lastRunSignatureByCell, from, to), signaturesByRun};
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

function moveInputNames(inputs: ResultInputs, from: string, to: string): ResultInputs {
  const renamed = (name: string): string => (name === from ? to : name);
  const imports = new Map(
    [...inputs.imports].map(([name, read]) => [renamed(name), read.map(renamed)] as const)
  );
  return {...inputs, sources: moveKey(inputs.sources, from, to), imports};
}

function moveKey<T>(map: ReadonlyMap<string, T>, from: string, to: string): ReadonlyMap<string, T> {
  return new Map([...map].map(([key, value]) => [key === from ? to : key, value] as const));
}
