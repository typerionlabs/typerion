import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Cell, Notebook} from '@typerionlabs/format';
import type {RunCell} from '@typerionlabs/runtime';

/*
 * Constants.
 */

const TYPE_ERRORS_REASON = 'The notebook has type errors. Fix them to run it.';

/*
 * Helpers.
 */

/**
 * What a press of Run does: run every built TypeScript cell and every Python cell in the notebook's
 * order, since a run drops any cell it leaves out, or say why it can't. Type errors anywhere block the
 * whole run, Python included, since a Python cell may read the TypeScript that failed.
 */
export function planRun(
  outcome: CheckOutcome,
  notebook: Notebook
):
  | {
      readonly kind: 'run';
      readonly cells: readonly RunCell[];
      readonly moduleUrlByPackage: ReadonlyMap<string, string>;
    }
  | {readonly kind: 'blocked'; readonly reason: string} {
  if (outcome.kind === 'crashed') {
    return {kind: 'blocked', reason: `The notebook couldn’t be checked, so it can’t run: ${outcome.message}`};
  }
  const {built} = outcome.result;
  if (built === undefined) {
    return {kind: 'blocked', reason: TYPE_ERRORS_REASON};
  }
  return {
    kind: 'run',
    cells: notebook.cells.flatMap(cell => computeRunCell(cell, built.javascriptByCell)),
    moduleUrlByPackage: built.moduleUrlByPackage
  };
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

/** A cell as the runtime runs it: TypeScript as its built JavaScript, and Python from its source. */
function computeRunCell(cell: Cell, javascriptByCell: ReadonlyMap<string, string>): readonly RunCell[] {
  if (cell.language === 'py') {
    return [{name: cell.name, language: 'python', source: cell.source}];
  }
  const javascript = javascriptByCell.get(cell.name);
  if (javascript === undefined) {
    return [];
  }
  // A view cell's shell goes with it, which the runtime writes into the cell's view frame.
  return cell.shell === undefined
    ? [{name: cell.name, javascript}]
    : [{name: cell.name, javascript, viewShell: cell.shell}];
}
