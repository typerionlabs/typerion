import type {DataIssueCode} from '@typerionlabs/format/data';
import type {PythonPackageErrorCode} from '@typerionlabs/python/errors';

import type {Checker} from '#/checkingLanguages.ts';
import type {ProblemSeverity} from '#/types/compile.ts';

/*
 * Types.
 */

/**
 * Every code a compile problem can carry. Codes are stable, since tools match on them. A checker's own
 * finding keeps its checker's name for it after the checker's prefix, as `ts2322` or `ty-invalid-assignment`.
 */
export type CompileCode =
  | (typeof COMPILE_CODES)[number]
  | DataIssueCode
  | `pypi-${PythonPackageErrorCode}`
  | `ts${number}`
  | `${NonNullable<(typeof CHECKER_CODES)[Checker]>['prefix']}${string}`;

/** A checker's own finding codes, each led by `prefix`, and the one its parser gives a syntax error. */
type CheckerCodes = {readonly prefix: string; readonly syntaxCode: string};

/*
 * Constants.
 */

/**
 * The codes of each checker whose type findings are advisory, because valid runtime code in a dynamic
 * language can exceed its model. A syntax error fails its cell at runtime with the language's own
 * message, so it never stops a run, and a publish refuses it. TypeScript's numbered codes follow
 * their own rules, and the R parser and DuckDB give no type findings.
 */
export const CHECKER_CODES = {
  typescript: undefined,
  python: {prefix: 'ty-', syntaxCode: 'ty-invalid-syntax'},
  lua: {prefix: 'lua-', syntaxCode: 'lua-syntax-error'},
  'r-parser': undefined,
  duckdb: undefined
} as const satisfies Readonly<Record<Checker, CheckerCodes | undefined>>;

/** The compiler's own codes, besides those of a checker, a data cell or a Python package. */
export const COMPILE_CODES = [
  'cell-import-invalid',
  'dependency-failed',
  'formula-unreadable',
  'generated-code-bug',
  'import-from-below',
  'invalid-shared-type',
  'live-value-statement',
  'luarocks-network',
  'luarocks-package',
  'luarocks-provider',
  'missing-html-view',
  'notebook-hash-mismatch',
  'notebook-import-cycle',
  'notebook-import-lock',
  'notebook-import-missing',
  'notebook-import-private',
  'notebook-import-removed',
  'notebook-import-unknown',
  'notebook-import-unpinned',
  'notebook-package-conflict',
  'notebook-package-unpinned',
  'notebook-snapshot-invalid',
  'notebook-source-invalid',
  'package-missing',
  'package-types-truncated',
  'package-unreachable',
  'package-untyped',
  'py-notebook-magic',
  'py-unshared',
  'r-unimported',
  'r-unshared',
  'reserved-name',
  'second-face',
  'sql-capability',
  'sql-table',
  'text-reference',
  'typescript-cell-code-import',
  'typescript-code-import',
  'unimportable-name',
  'unsupported-import'
] as const;

const ADVISORY_CHECKER_CODES: readonly CheckerCodes[] = Object.values(CHECKER_CODES).filter(
  codes => codes !== undefined
);

const NATIVE_SYNTAX_ERROR_CODES: ReadonlySet<string> = new Set(
  ADVISORY_CHECKER_CODES.map(codes => codes.syntaxCode)
);

const TYPESCRIPT_CODE = /^ts(\d+)$/;

/** TypeScript numbers its syntax and grammar errors from 1000 to 1999: code it can't compile as written. */
const TYPESCRIPT_SYNTAX_CODES = {first: 1000, last: 1999} as const;

/**
 * TypeScript's findings about an import the runtime can't wire: a module that isn't there, or a name it
 * doesn't share. Each is a notebook's structure, not a type.
 */
const TYPESCRIPT_IMPORT_CODES: ReadonlySet<string> = new Set([
  'ts2305',
  'ts2306',
  'ts2307',
  'ts2459',
  'ts2460',
  'ts2614',
  'ts2724',
  'ts2792'
]);

/** Cross-language code imports fail their own cell at runtime rather than preventing the run. */
export const CELL_CODE_IMPORT_CODE = 'typescript-cell-code-import';

/** A failed formula falls back to its TeX while the cell runs. */
export const BROKEN_FORMULA_CODE = 'formula-unreadable';

/**
 * A text cell's live value that names a cell above it can't read: a cell that isn't there, one below
 * it, or a value that cell doesn't share.
 */
export const TEXT_REFERENCE_CODE = 'text-reference';

/** Problems a run meets on its own terms, by falling back or failing the one cell, so it never waits. */
const RUN_NOTICE_CODES: ReadonlySet<string> = new Set([
  CELL_CODE_IMPORT_CODE,
  BROKEN_FORMULA_CODE,
  'missing-note',
  'duplicate-note',
  'missing-source',
  'invalid-reference'
]);

/*
 * Helpers.
 */

/**
 * Whether a problem stops its cell running. A type finding never does, in any language: the cell runs
 * and its finding stays in view. Code that can't compile, and a notebook the runtime can't wire, do.
 * A problem without `kind` is a cell's.
 */
export function checkStopsRun(problem: {
  readonly severity?: ProblemSeverity;
  readonly code?: string;
  readonly kind?: 'cell' | 'notebook';
}): boolean {
  return (
    problem.severity === 'error' &&
    !checkIsTypeFinding(problem) &&
    !NATIVE_SYNTAX_ERROR_CODES.has(problem.code ?? '') &&
    !RUN_NOTICE_CODES.has(problem.code ?? '')
  );
}

/**
 * Whether a problem refuses a publish. Every error does except a Python or Lua type finding, which
 * the editor shows as a notice. A TypeScript type error does, since it often means a result that's
 * wrong without failing.
 */
export function checkStopsPublish(problem: {
  readonly severity?: ProblemSeverity;
  readonly code?: string;
  readonly kind?: 'cell' | 'notebook';
}): boolean {
  return problem.severity === 'error' && !checkIsNativeTypeFinding(problem);
}

/**
 * Whether the editor shows a problem as an error rather than a notice: one that stops a run, or a
 * TypeScript type error, which runs but refuses a publish.
 */
export function checkIsShownAsError(problem: {
  readonly severity?: ProblemSeverity;
  readonly code?: string;
  readonly kind?: 'cell' | 'notebook';
}): boolean {
  return checkStopsRun(problem) || (problem.severity === 'error' && checkIsTypeScriptTypeFinding(problem));
}

/** A cell's TypeScript finding that isn't syntax or an import. A notebook's own stays structural. */
export function checkIsTypeScriptTypeFinding(problem: Parameters<typeof checkStopsRun>[0]): boolean {
  const number = Number(TYPESCRIPT_CODE.exec(problem.code ?? '')?.[1] ?? Number.NaN);
  if (problem.kind === 'notebook' || Number.isNaN(number)) {
    return false;
  }
  const isSyntax = number >= TYPESCRIPT_SYNTAX_CODES.first && number <= TYPESCRIPT_SYNTAX_CODES.last;
  return !isSyntax && !TYPESCRIPT_IMPORT_CODES.has(problem.code ?? '');
}

function checkIsTypeFinding(problem: Parameters<typeof checkStopsRun>[0]): boolean {
  return checkIsNativeTypeFinding(problem) || checkIsTypeScriptTypeFinding(problem);
}

function checkIsNativeTypeFinding(problem: Parameters<typeof checkStopsRun>[0]): boolean {
  const code = problem.code ?? '';
  return (
    ADVISORY_CHECKER_CODES.some(codes => code.startsWith(codes.prefix)) &&
    !NATIVE_SYNTAX_ERROR_CODES.has(code)
  );
}
