import type {CompileProblem, ProblemFix, ProblemSeverity} from '@typerionlabs/compiler';
import {checkIsShownAsError, checkStopsRun} from '@typerionlabs/compiler/run-problems';

/*
 * Types.
 */

/** A problem in one cell, at offsets into its source as the editor holds it. */
export type CellProblem = {
  readonly from: number;
  readonly to: number;
  readonly line: number;
  readonly column: number;
  readonly severity: ProblemSeverity;
  readonly message: string;
  /** TypeScript's own code, as `TS2322`, or `undefined` for the compiler's own problems. */
  readonly code: string | undefined;
  /** Whether a type checker found it, rather than the compiler itself or one of the editor's checks. */
  readonly isTypeError: boolean;
  /** Keeps the compiler's execution decision when its diagnostic code is omitted from display. */
  readonly isRunStopping?: boolean;
  /** Keeps the compiler's decision to show it as an error rather than a notice, for the same reason. */
  readonly isShownAsError?: boolean;
  /** An incomplete Python statement can settle after the author finishes typing its line. */
  readonly isSyntaxError?: true;
  /** The ways to fix it, each named by its whole title. */
  readonly fixes?: readonly ProblemFix[];
  readonly unknownCell?: string;
};

type ImportRun = {readonly status: string; readonly completedRevision: number};

/*
 * Constants.
 */

/** A pause in typing this long checks the notebook and reveals unfinished-line syntax errors. */
export const CHECK_DELAY_MS = 250;

const TYPESCRIPT_CODE = /^ts(\d+)$/;

/**
 * The codes a type checker's findings carry: TypeScript's, Python's from ty, and Lua's from its
 * analyzer. A new checker's codes read as the compiler's own until they're placed here.
 */
const TYPE_CHECKER_CODES: readonly RegExp[] = [
  TYPESCRIPT_CODE,
  /^ty-/,
  /^lua-/,
  /^py-unshared$/,
  /^r-unshared$/
];

/** Syntax errors, which wait while their line is being typed. */
const SYNTAX_ERROR_CODES: ReadonlySet<string> = new Set(['ty-invalid-syntax', 'lua-syntax-error']);

/*
 * Helpers.
 */

/**
 * A check can finish after typing has shortened the cell, so each range is clamped to `source`. A
 * problem with no range covers the cell's first line.
 */
export function computeCellProblems(
  problems: readonly CompileProblem[],
  cellName: string,
  source: string
): readonly CellProblem[] {
  const lineStarts = computeLineStarts(source);
  return problems.flatMap(problem => {
    if (problem.kind !== 'cell' || problem.cell !== cellName) {
      return [];
    }
    const range = problem.range ?? {line: 1, column: 1, endLine: 1, endColumn: 1};
    const from = computeOffset(lineStarts, source.length, range.line, range.column);
    const to = Math.max(from, computeOffset(lineStarts, source.length, range.endLine, range.endColumn));
    const code = TYPESCRIPT_CODE.exec(problem.code)?.[1];
    const placed: CellProblem = {
      from,
      to,
      line: range.line,
      column: range.column,
      severity: problem.severity,
      message: problem.message,
      code: code === undefined ? undefined : `TS${code}`,
      isTypeError: checkIsTypeCheckerCode(problem.code),
      isRunStopping: checkStopsRun(problem),
      isShownAsError: checkIsShownAsError(problem),
      ...(SYNTAX_ERROR_CODES.has(problem.code) ? {isSyntaxError: true as const} : {})
    };
    const contextual = withUnknownCell(placed, problem.unknownCell);
    return [problem.fixes === undefined ? contextual : {...contextual, fixes: problem.fixes}];
  });
}

function withUnknownCell(problem: CellProblem, unknownCell: string | undefined): CellProblem {
  if (unknownCell === undefined) {
    return problem;
  }
  return {...problem, unknownCell};
}

/** Uses the runtime's existing explanation only while the imported cell has no successful result. */
export function contextualizeCellProblems(
  problems: readonly CellProblem[],
  runs: ReadonlyMap<string, {readonly status: string; readonly completedRevision: number}>
): readonly CellProblem[] {
  return problems.map(problem => {
    const owner = problem.unknownCell;
    if (problem.code !== 'TS18046' || owner === undefined || !checkNeedsRunContext(runs.get(owner))) {
      return problem;
    }
    return {
      ...problem,
      message: `${problem.message}\n\`cell:${owner}\` hasn't run, so this cell can't read it.`
    };
  });
}

function checkNeedsRunContext(run: ImportRun | undefined): boolean {
  if (run === undefined || run.status === 'failed' || run.status === 'skipped') {
    return true;
  }
  return run.status !== 'finished' && run.completedRevision === 0;
}

/**
 * Whether a compiled problem's code is a type checker's. `py-unshared` is ty's finding about a name
 * another cell keeps to itself, reworded, so it counts as ty's. `r-unshared` is the same finding for R,
 * which no checker makes, so it counts alike.
 */
export function checkIsTypeCheckerCode(code: string): boolean {
  return TYPE_CHECKER_CODES.some(pattern => pattern.test(code));
}

/**
 * Whether any problem prevents its cell from running again. A placed diagnostic retains the compiler's
 * decision, while prose keeps its own diagnostic code.
 */
export function checkProblemsStopRun(
  problems: readonly Partial<Pick<CellProblem, 'severity' | 'code' | 'isRunStopping'>>[]
): boolean {
  return problems.some(problem => problem.isRunStopping ?? checkStopsRun(problem));
}

/** Whether a problem shows as an error rather than a notice, as `checkIsShownAsError` decides. */
export function checkCellProblemIsShownAsError(
  problem: Partial<Pick<CellProblem, 'severity' | 'code' | 'isRunStopping' | 'isShownAsError'>>
): boolean {
  return problem.isShownAsError ?? problem.isRunStopping ?? checkIsShownAsError(problem);
}

/** Older reader builds lack severity and retain their existing diagnostics until rebuilt. */
export function listReaderProblems<
  T extends Partial<Pick<CellProblem, 'severity' | 'code' | 'isRunStopping' | 'isShownAsError'>>
>(problems: readonly T[]): readonly T[] {
  return problems.filter(
    problem => problem.severity === undefined || checkCellProblemIsShownAsError(problem)
  );
}

/** The problems a list names. An unused import is faded in the code, which is all it needs. */
export function listNamedProblems<T extends Pick<CellProblem, 'severity'>>(
  problems: readonly T[]
): readonly T[] {
  return problems.filter(problem => problem.severity !== 'unused');
}

/** Keeps both checkers' diagnostics in compiler-then-prose order. */
export function mergeCellProblems(
  compiled: readonly CellProblem[],
  prose: readonly CellProblem[]
): readonly CellProblem[] {
  if (compiled.length === 0) {
    return prose;
  }
  if (prose.length === 0) {
    return compiled;
  }
  return compiled.concat(prose);
}

/** Where each line of `source` starts, as a UTF-16 offset. */
function computeLineStarts(source: string): readonly number[] {
  return [0, ...[...source.matchAll(/\n/g)].map(match => match.index + 1)];
}

function computeOffset(lineStarts: readonly number[], length: number, line: number, column: number): number {
  const lineStart = lineStarts[line - 1];
  if (lineStart === undefined) {
    return length;
  }
  const lineEnd = (lineStarts[line] ?? length + 1) - 1;
  return Math.min(lineStart + column - 1, lineEnd);
}
