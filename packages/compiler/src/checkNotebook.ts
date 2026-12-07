/*
 * What a check of one notebook file reports: each problem the editor's TypeScript and Python checkers
 * would show before it runs, in the editor's own words, and where, and each R cell R itself can't
 * parse. The file is read and built with the same `format` and `compiler` code as the editor. What
 * this check can't cover is a notice.
 */

import {ERROR_CODES, readNotebookFile, WARNING_CODES} from '@typerionlabs/format';
import type {
  CellLanguage,
  ErrorCode,
  Notebook,
  Problem as FileProblem,
  WarningCode
} from '@typerionlabs/format';
import {DATA_ISSUE_CODES} from '@typerionlabs/format/data';
import {PYTHON_PACKAGE_ERROR_CODES} from '@typerionlabs/python/errors';

import {buildNotebook} from '#/buildNotebook.ts';
import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import type {CompileTools} from '#/compileTools.ts';
import {checkFragmentLinks} from '#/fragmentLinks.ts';
import {COMPILE_CODES} from '#/runProblems.ts';
import type {CompileCode} from '#/runProblems.ts';
import type {BuildResult, CompileProblem, DependencyResolution, ProblemSeverity} from '#/types/compile.ts';

/*
 * Types.
 */

/**
 * One problem, in the shape `--json` prints, which is a contract: a change to it is a major version.
 * `cell` is `null` for the file or the notebook as a whole. Then `line` is the file's, or `null` for the
 * notebook's own. `line` and `column` count from 1, and a column counts UTF-16 code units. The fields
 * are `null` rather than absent so every object has every key. `code` names the kind of problem, so a
 * tool matches it rather than the message.
 */
export type Problem = {
  readonly cell: string | null;
  readonly line: number | null;
  readonly column: number | null;
  readonly severity: Exclude<ProblemSeverity, 'unused'>;
  readonly message: string;
  readonly language: CellLanguage | null;
  readonly code: CheckCode;
};

/** A code a check's problem can carry: one of `CHECK_CODES`, or a checker's own. */
export type CheckCode = ErrorCode | WarningCode | CompileCode | (typeof CHECK_ONLY_CODES)[number];

/**
 * A check's problems, and what it couldn't check, such as an import from outside the library. A file
 * that reads as a notebook also carries it and its build, which a run plans from.
 */
export type CheckResult = {
  readonly problems: readonly Problem[];
  readonly notices: readonly string[];
  readonly built: {readonly notebook: Notebook; readonly build: BuildResult} | undefined;
};

/**
 * Finds what a `typerion:<workspace>/<name>` import brings. `unchecked` is a node this checker can't
 * read, such as another author's notebook, which checks as if its module were absent. `pinnedHash`
 * identifies the requested published snapshot when the notebook has a lock for that import.
 */
export type ImportResolver = (
  specifier: string,
  pinnedHash?: string
) => Promise<DependencyResolution | {readonly kind: 'unchecked'}>;

/** Where a cell's R can't be parsed, counted from 1, in R's own words. */
export type RSyntaxError = {
  readonly line: number | null;
  readonly column: number | null;
  readonly message: string;
};

/**
 * R's parser, or why there isn't one, such as being offline. `close` ends the R it started. `skipped`
 * is for a caller that meets R's syntax errors another way, such as a run, as each R cell runs.
 */
export type RParserOutcome =
  | {
      readonly kind: 'parser';
      readonly parse: (source: string) => Promise<RSyntaxError | undefined>;
      readonly close: () => void;
    }
  | {readonly kind: 'unchecked'; readonly reason: string}
  | {readonly kind: 'skipped'};

/*
 * Constants.
 */

/** The codes of problems only a check finds, which the editor meets another way or not at all. */
const CHECK_ONLY_CODES = ['check-failed', 'r-syntax-error', 'text-fragment-link'] as const;

/**
 * Every code a check's problem can carry, besides a checker's own: TypeScript's as `ts2322`, ty's as
 * `ty-invalid-assignment` and the Lua analyzer's as `lua-param-type-mismatch`. Codes are stable.
 */
export const CHECK_CODES: readonly CheckCode[] = [
  ...ERROR_CODES,
  ...WARNING_CODES,
  ...COMPILE_CODES,
  ...DATA_ISSUE_CODES,
  ...PYTHON_PACKAGE_ERROR_CODES.map(code => `pypi-${code}` as const),
  ...CHECK_ONLY_CODES
];

/** TypeScript's "Cannot find module", which an unchecked import would raise. */
const MISSING_MODULE_CODE = 'ts2307';

/** An npm package whose registry couldn't be reached, as against one npm doesn't have. */
const UNREACHABLE_CODE = 'package-unreachable';

/** A PyPI package that couldn't be fetched. Its message already says to check the connection. */
const PYPI_UNREACHABLE_CODE = 'pypi-network';

/** The package a compiler message names, in single quotes. */
const QUOTED_NAME = /(?<![A-Za-z])'([^']+)'/;

/** The package a package failure labels, in backticks, for a reason that names none. */
const LABELED_NAME = /`([^`]+)`/;

/**
 * Every problem in `source`: the file's own lines first, then each cell's in cell order, each by line,
 * then the notebook's. An import `resolve` leaves unchecked is a notice, and its names are `any`. R's
 * parser loads only for a notebook with R cells.
 * @sideEffect Async: builds the notebook, which fetches npm packages' types, asks `resolve` for each
 * node the cells import, and parses R cells with what `loadRParser` gives.
 */
export async function checkNotebook(
  tools: CompileTools,
  source: string,
  resolve: ImportResolver,
  loadRParser: () => Promise<RParserOutcome>,
  checkSql?: (notebook: Notebook) => Promise<readonly Problem[]>
): Promise<CheckResult> {
  const read = readNotebookFile(source);
  const fileProblems = read.problems.map(describeFileProblem);
  if (read.notebook === undefined) {
    return {problems: fileProblems, notices: [], built: undefined};
  }
  const unchecked = new Set<string>();
  const result = await buildNotebook(tools, read.notebook, async (specifier, pinnedHash) => {
    const resolution = await resolve(specifier, pinnedHash);
    if (resolution.kind !== 'unchecked') {
      return resolution;
    }
    unchecked.add(specifier);
    return {kind: 'missing'};
  });
  const languages = new Map(read.notebook.cells.map(cell => [cell.name, cell.language]));
  const problems = [
    ...fileProblems,
    ...result.problems
      .filter(problem => !checkIsUncheckedImport(problem, unchecked))
      .flatMap(problem => describeCompileProblem(problem, languages)),
    ...result.packageFailures
      .filter(failure => !result.problems.some(problem => problem.message === failure.reason))
      .map(({reason, isUnreachable, code}): Problem => ({
        cell: null,
        line: null,
        column: null,
        severity: isUnreachable === true ? 'warning' : 'error',
        message: reason,
        language: null,
        code
      }))
  ];
  const r = await checkRCells(read.notebook, loadRParser);
  const notices = [
    ...[...unchecked].toSorted().map(specifier => `Not checked: imports ${specifier}.`),
    ...r.notices
  ];
  return {
    problems: orderByCell(read.notebook, [
      ...problems,
      ...r.problems,
      ...((await checkSql?.(read.notebook)) ?? []),
      ...(await checkFragmentLinks(read.notebook))
    ]),
    notices,
    built: {notebook: read.notebook, build: result}
  };
}

/**
 * The problems as lines a person or an agent reads: `<cell>:<line>:<column> <severity> <message>`, with
 * `<file>:<line>` for a line of the file and `<file>` for the notebook's own, then a summary. A message
 * of several lines, such as TypeScript's chain of reasons, keeps its own continuation lines, each
 * indented. Columns count UTF-16 code units, as the editor's do.
 */
export function formatProblems(fileName: string, problems: readonly Omit<Problem, 'code'>[]): string {
  const lines = problems.map(
    problem => `${formatPlace(fileName, problem)} ${problem.severity} ${problem.message}`
  );
  return [...lines, formatSummary(fileName, problems.length)].join('\n');
}

/*
 * Helpers.
 */

function describeFileProblem(problem: FileProblem): Problem {
  const {line, severity, message, code} = problem;
  return {cell: null, line, column: null, severity, message, language: null, code};
}

/** The problem as the check prints it, or none for an unused import, which the editor only fades. */
function describeCompileProblem(
  problem: CompileProblem,
  languages: ReadonlyMap<string, CellLanguage>
): readonly Problem[] {
  const {severity, message, code} = softenUnreachable(problem);
  if (severity === 'unused') {
    return [];
  }
  if (problem.kind === 'notebook') {
    return [{cell: null, line: null, column: null, severity, message, language: null, code}];
  }
  const {cell, range} = problem;
  const language = languages.get(cell) ?? null;
  return [
    {cell, line: range?.line ?? null, column: range?.column ?? null, severity, message, language, code}
  ];
}

/**
 * A package that couldn't be fetched, most often while offline, leaves its imports unchecked but says
 * nothing wrong with the notebook, so it warns rather than fails the check, in every ecosystem.
 */
function softenUnreachable(problem: CompileProblem): CompileProblem {
  if (problem.code === PYPI_UNREACHABLE_CODE) {
    return {...problem, severity: 'warning'};
  }
  if (problem.code !== UNREACHABLE_CODE) {
    return problem;
  }
  const name =
    QUOTED_NAME.exec(problem.message)?.[1] ?? LABELED_NAME.exec(problem.message)?.[1] ?? 'this package';
  const message = `Couldn't fetch the types of '${name}', so its imports aren't type-checked. Run again online to check them.`;
  return {...problem, severity: 'warning', message};
}

function checkIsUncheckedImport(problem: CompileProblem, unchecked: ReadonlySet<string>): boolean {
  if (problem.code !== MISSING_MODULE_CODE) {
    return false;
  }
  return [...unchecked].some(specifier => problem.message.includes(`'${specifier}'`));
}

/**
 * Each R cell's syntax error, or the notice that says why R's syntax went unchecked.
 * @sideEffect Async: loads R's parser when the notebook has R cells, parses them, and closes it.
 */
async function checkRCells(
  notebook: Notebook,
  loadRParser: () => Promise<RParserOutcome>
): Promise<{readonly problems: readonly Problem[]; readonly notices: readonly string[]}> {
  const rCells = notebook.cells.filter(cell => CHECKING_LANGUAGES[cell.language].checker === 'r-parser');
  if (rCells.length === 0) {
    return {problems: [], notices: []};
  }
  const parser = await loadRParser();
  if (parser.kind === 'skipped') {
    return {problems: [], notices: []};
  }
  if (parser.kind === 'unchecked') {
    return {problems: [], notices: [`R syntax not checked: ${parser.reason}.`]};
  }
  try {
    const problems = await Promise.all(
      rCells.map(async (cell): Promise<readonly Problem[]> => {
        const error = await parser.parse(cell.source);
        if (error === undefined) {
          return [];
        }
        const {line, column, message} = error;
        return [
          {cell: cell.name, line, column, severity: 'error', message, language: 'r', code: 'r-syntax-error'}
        ];
      })
    );
    return {problems: problems.flat(), notices: []};
  } finally {
    parser.close();
  }
}

/** Problems in cell order, each cell's by line, after the file's own lines and before the notebook's. */
function orderByCell(notebook: Notebook, problems: readonly Problem[]): readonly Problem[] {
  const order = new Map(notebook.cells.map((cell, index) => [cell.name, index]));
  const rank = (problem: Problem): number => {
    if (problem.cell === null) {
      return problem.line === null ? order.size : -1;
    }
    return order.get(problem.cell) ?? order.size;
  };
  return problems.toSorted((left, right) => rank(left) - rank(right) || (left.line ?? 0) - (right.line ?? 0));
}

function formatPlace(fileName: string, problem: Omit<Problem, 'code'>): string {
  const where = problem.cell ?? fileName;
  if (problem.line === null) {
    return where;
  }
  return problem.column === null ? `${where}:${problem.line}` : `${where}:${problem.line}:${problem.column}`;
}

function formatSummary(fileName: string, count: number): string {
  if (count === 0) {
    return `No problems in ${fileName}.`;
  }
  return `${count} ${count === 1 ? 'problem' : 'problems'} in ${fileName}.`;
}
