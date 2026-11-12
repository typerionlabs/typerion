import type {BuiltNotebook, CompileProblem} from '@typerionlabs/compiler';
import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Cell, Notebook} from '@typerionlabs/format';
import type {RunCell, RunDependencies} from '@typerionlabs/runtime';

import {checkIsTypeCheckerCode} from '#/cellProblems.ts';
import {readCranPins} from '#/lib/cranPins.ts';
import {computeRuntimeDependencies} from '#/runtimeDependencies.ts';

/*
 * Constants.
 */

/** Why an unbuilt notebook can't run, by whether a type checker found every error that stopped it. */
const BLOCKED_REASONS = {
  types: 'The notebook has type errors. Fix them to run it.',
  other: 'The notebook has errors. Fix them to run it.'
} as const;

/*
 * Helpers.
 */

/**
 * Runs built cells and native sources in notebook order, keeping SQL's compiled import graph.
 * Type errors block every language because a reader may depend on the cell that failed its check.
 * `imports` says whether the run takes the notebooks the build captured, which the reader doesn't yet.
 */
export function planRun(
  outcome: CheckOutcome,
  notebook: Notebook,
  imports: 'captured' | 'left out'
):
  | {
      readonly kind: 'run';
      readonly cells: readonly RunCell[];
      readonly moduleUrlByPackage: ReadonlyMap<string, string>;
      /** The imported notebooks the build captured, or `undefined` when the cells import none. */
      readonly imports: RunDependencies | undefined;
    }
  | {readonly kind: 'blocked'; readonly reason: string} {
  if (outcome.kind === 'crashed') {
    return {kind: 'blocked', reason: `The notebook couldn’t be checked, so it can’t run: ${outcome.message}`};
  }
  if (outcome.kind === 'unanswered') {
    return {kind: 'blocked', reason: outcome.message};
  }
  const {built} = outcome.result;
  if (built === undefined) {
    return {kind: 'blocked', reason: chooseBlockedReason(outcome.result.problems)};
  }
  return computeCheckedRun(built, notebook, imports);
}

/**
 * The cells edited after the edit counted `startedAt`, which a run that waited for its check doesn't
 * hold, from each cell's count at its last edit.
 */
export function listCellsEditedSince(
  lastEditByCell: ReadonlyMap<string, number>,
  startedAt: number
): readonly string[] {
  return [...lastEditByCell].flatMap(([cellName, count]) => (count > startedAt ? [cellName] : []));
}

function chooseBlockedReason(problems: readonly CompileProblem[]): string {
  const errors = problems.filter(problem => problem.severity === 'error');
  if (errors.every(problem => checkIsTypeCheckerCode(problem.code))) {
    return BLOCKED_REASONS.types;
  }
  return BLOCKED_REASONS.other;
}

function computeCheckedRun(
  built: BuiltNotebook,
  notebook: Notebook,
  imports: 'captured' | 'left out'
): ReturnType<typeof planRun> {
  const cranPins = readCranPins(notebook);
  if (cranPins.kind === 'refused') {
    return {kind: 'blocked', reason: cranPins.reason};
  }
  const packages = cranPins.pins;
  const cells = notebook.cells.flatMap((cell): readonly RunCell[] => {
    if (cell.language === 'r') {
      return [{name: cell.name, language: 'r', source: cell.source, packages}];
    }
    return computeRunCell(cell, built);
  });
  if (imports === 'left out' || built.dependencies === undefined) {
    return {kind: 'run', cells, moduleUrlByPackage: built.moduleUrlByPackage, imports: undefined};
  }
  const captured = computeRuntimeDependencies(built.dependencies, cells);
  if (captured.kind === 'refused') {
    return {kind: 'blocked', reason: captured.reason};
  }
  return {kind: 'run', cells, moduleUrlByPackage: built.moduleUrlByPackage, imports: captured.dependencies};
}

/** Built SQL retains the same import graph and view shell as other compiled cells. */
function computeRunCell(cell: Cell, built: BuiltNotebook): readonly RunCell[] {
  if (cell.language === 'py') {
    return [{name: cell.name, language: 'python', source: cell.source, packages: built.pythonPackages}];
  }
  const javascript = built.javascriptByCell.get(cell.name);
  if (javascript === undefined) {
    return [];
  }
  if (cell.language === 'sql') {
    return [{name: cell.name, language: 'sql', javascript, viewShell: cell.shell}];
  }
  return [{name: cell.name, javascript, viewShell: cell.shell}];
}
