import type {RuntimeLoad} from '@typerionlabs/runtime';

import type {CellProblem} from '#/cellProblems.ts';
import {describeErrors} from '#/cellStatus.ts';
import {RUNTIME_UNREACHABLE_TEXT} from '#/lib/runtimeLoad.ts';
import type {CheckState} from '#/state/check.ts';

/**
 * The notebook's one line about itself: an error thrown outside any cell or why Run all did nothing,
 * then what it waits for, then the check's answer with how long it took. Nothing runs until the runtime
 * is ready, so a count waits for it. The line stays short enough for one line at phone width.
 */
export function computeCheckLine(
  check: CheckState,
  notice: string | undefined,
  errors: readonly CellProblem[],
  load: RuntimeLoad
): {readonly text: string; readonly tone: 'muted' | 'ok' | 'error'} {
  if (notice !== undefined) {
    return {text: notice, tone: 'error'};
  }
  if (load === 'unreachable') {
    return {text: RUNTIME_UNREACHABLE_TEXT, tone: 'error'};
  }
  if (check.kind === 'checking' && check.round === 'first') {
    return {text: 'Loading the type checker…', tone: 'muted'};
  }
  if (check.kind === 'crashed' || check.kind === 'unanswered') {
    return {text: `The type checker crashed: ${check.message}`, tone: 'error'};
  }
  if (load === 'loading') {
    return {text: 'Loading the runtime…', tone: 'muted'};
  }
  if (check.kind === 'checking') {
    return {text: 'Type-checking…', tone: 'muted'};
  }
  if (check.notebookProblem !== undefined) {
    return {text: check.notebookProblem, tone: 'error'};
  }
  const timing = check.checkMs === undefined ? '' : ` · ${Math.round(check.checkMs)} ms`;
  if (errors.length > 0) {
    return {text: `${describeErrors(errors)}${timing}`, tone: 'error'};
  }
  return {text: `No type errors${timing}`, tone: 'ok'};
}
