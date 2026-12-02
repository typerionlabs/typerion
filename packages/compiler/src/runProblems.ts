import type {ProblemSeverity} from '#/types/compile.ts';

/*
 * Constants.
 */

/** Python type findings are advisory because valid runtime code can exceed the checker's model. */
export const PYTHON_TYPE_CODE_PREFIX = 'ty-';

/** Cross-language code imports fail their own cell at runtime rather than preventing the run. */
export const CELL_CODE_IMPORT_CODE = 'typescript-cell-code-import';

/** A failed formula falls back to its TeX while the cell runs. */
export const BROKEN_FORMULA_CODE = 'formula-unreadable';

/*
 * Helpers.
 */

/** Only errors that prevent execution stop a run. Type and prose advice stays with the author. */
export function checkStopsRun(problem: {
  readonly severity?: ProblemSeverity;
  readonly code?: string;
}): boolean {
  return (
    problem.severity === 'error' &&
    !problem.code?.startsWith(PYTHON_TYPE_CODE_PREFIX) &&
    problem.code !== CELL_CODE_IMPORT_CODE &&
    problem.code !== BROKEN_FORMULA_CODE &&
    problem.code !== 'missing-note' &&
    problem.code !== 'duplicate-note' &&
    problem.code !== 'missing-source' &&
    problem.code !== 'invalid-reference'
  );
}
