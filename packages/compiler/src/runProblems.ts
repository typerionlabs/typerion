import type {ProblemSeverity} from '#/types/compile.ts';

/*
 * Constants.
 */

/** Python type findings are advisory because valid runtime code can exceed the checker's model. */
export const PYTHON_TYPE_CODE_PREFIX = 'ty-';

/**
 * Lua analyzer findings are advisory for the same reason, since Lua is dynamically typed as Python is.
 * A syntax error fails the cell at runtime with Lua's own message, as Python's does.
 */
export const LUA_CHECKER_CODE_PREFIX = 'lua-';

/** Lua's parser, not its analyzer, finds a syntax error, so it is not one of the advisory findings. */
const LUA_SYNTAX_ERROR_CODE = 'lua-syntax-error';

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
    !checkIsLuaNotice(problem) &&
    problem.code !== LUA_SYNTAX_ERROR_CODE &&
    problem.code !== CELL_CODE_IMPORT_CODE &&
    problem.code !== BROKEN_FORMULA_CODE &&
    problem.code !== 'missing-note' &&
    problem.code !== 'duplicate-note' &&
    problem.code !== 'missing-source' &&
    problem.code !== 'invalid-reference'
  );
}

/**
 * Whether a problem refuses a publish. Every error does, except a Lua analyzer finding: the editor shows
 * it as a notice, and neither a run nor a publish waits on it.
 */
export function checkStopsPublish(problem: {
  readonly severity?: ProblemSeverity;
  readonly code?: string;
}): boolean {
  return problem.severity === 'error' && !checkIsLuaNotice(problem);
}

function checkIsLuaNotice(problem: {readonly code?: string}): boolean {
  return problem.code?.startsWith(LUA_CHECKER_CODE_PREFIX) === true && problem.code !== LUA_SYNTAX_ERROR_CODE;
}
