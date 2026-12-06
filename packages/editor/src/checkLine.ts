import type {RuntimeLoad} from '@typerionlabs/runtime';

import {checkCellProblemIsShownAsError} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {describeErrors, describeNotices} from '#/cellStatus.ts';
import {RUNTIME_UNREACHABLE_TEXT} from '#/lib/runtimeLoad.ts';
import type {CheckSummary} from '#/state/cells.ts';
import type {CheckState} from '#/state/check.ts';

/*
 * Types.
 */

/**
 * The check line in two parts. `heard` is the settled outcome, the only part screen readers hear, so a
 * pause in typing says nothing new unless the outcome changed. `wait` is what the line shows in its
 * place while a check or the runtime is on its way.
 */
type CheckLine = {
  readonly heard: string | undefined;
  readonly wait: string | undefined;
  readonly tone: 'muted' | 'ok' | 'error';
};

/*
 * Helpers.
 */

/**
 * The notebook's one line about itself: an error thrown outside any cell or why Run all did nothing,
 * then a crash, then what it waits for, then the check's answer. Nothing runs
 * until the runtime is ready, so a count waits for it.
 */
export function computeCheckLine(
  check: CheckState,
  notice: string | undefined,
  errors: readonly CellProblem[],
  load: RuntimeLoad
) {
  if (notice !== undefined) {
    return settle(notice, 'error');
  }
  if (load === 'unreachable') {
    return settle(RUNTIME_UNREACHABLE_TEXT, 'error');
  }
  const summary = check.kind === 'checking' ? check.previous : check;
  if (summary === undefined) {
    return {heard: undefined, wait: 'Loading the type checker…', tone: 'muted' as const};
  }
  const outcome = describeOutcome(summary, errors);
  if (summary.kind !== 'checked' && check.kind !== 'checking') {
    return outcome;
  }
  if (load === 'loading') {
    return {...outcome, wait: 'Loading the runtime…', tone: 'muted' as const};
  }
  if (check.kind === 'checking') {
    return {...outcome, wait: 'Type-checking…', tone: 'muted' as const};
  }
  return outcome;
}

/** The line a check's summary settles on. Only a checker that answered with an error crashed. */
function describeOutcome(summary: CheckSummary, errors: readonly CellProblem[]): CheckLine {
  if (summary.kind === 'crashed') {
    return settle(`The type checker crashed: ${summary.message}`, 'error');
  }
  if (summary.kind === 'unanswered') {
    return settle(summary.message, 'error');
  }
  if (summary.notebookProblem !== undefined) {
    return settle(summary.notebookProblem, 'error');
  }
  const shown = errors.filter(checkCellProblemIsShownAsError);
  if (shown.length > 0) {
    return settle(describeErrors(shown), 'error');
  }
  if (errors.length > 0) {
    return settle(describeNotices(errors.length), 'muted');
  }
  return settle('No type errors', 'ok');
}

function settle(heard: string, tone: CheckLine['tone']): CheckLine {
  return {heard, wait: undefined, tone};
}
