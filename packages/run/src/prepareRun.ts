/*
 * A notebook file made ready to run: checked as `typerion-check` checks it, then planned as the editor
 * plans a run of every cell, through the same `planRun`. A notebook with an error, or whose plan is
 * blocked, comes back as its problems, and runs nothing.
 */

import type {CompileTools} from '@typerionlabs/compiler';
import {checkNotebook} from '@typerionlabs/compiler/check';
import type {ImportResolver, Problem, RParserOutcome} from '@typerionlabs/compiler/check';
import {checkStopsRun} from '@typerionlabs/compiler/run-problems';
import {planRun} from '@typerionlabs/editor/run-plan';
import type {CellLanguage} from '@typerionlabs/format';
import {isTextCell} from '@typerionlabs/format/languages';
import type {RunCell} from '@typerionlabs/runtime';

/*
 * Types.
 */

/** A check's problem, or the run's own refusal of a notebook whose plan is blocked. */
export type RunProblem = Omit<Problem, 'code'> & {readonly code: Problem['code'] | typeof RUN_BLOCKED_CODE};

/** A cell the run sends, with the language the report names it by. */
export type ReportedCell = {readonly name: string; readonly language: CellLanguage};

/**
 * A run ready to send to the runtime, in plain data the browser page receives as it is. Its problems
 * are warnings only, which run anyway.
 */
export type PreparedRun =
  | {
      readonly kind: 'run';
      readonly cells: readonly RunCell[];
      readonly moduleUrlByPackage: readonly (readonly [string, string])[];
      /** The lock's `[data]` table: the notebook's files, each by the SHA-256 the lock pins. */
      readonly files: Readonly<Record<string, string>>;
      readonly reported: readonly ReportedCell[];
      readonly problems: readonly Problem[];
      readonly notices: readonly string[];
    }
  | {
      readonly kind: 'problems';
      readonly problems: readonly RunProblem[];
      readonly notices: readonly string[];
    };

/*
 * Constants.
 */

/** A run meets an R cell's syntax error as that cell's own error when it runs. */
const R_PARSED_WHEN_RUN: RParserOutcome = {kind: 'skipped'};

const RUN_BLOCKED_CODE = 'run-blocked';

/*
 * Helpers.
 */

/**
 * The run of every cell in `source`, or the problems that keep it from running.
 * @sideEffect Async: builds the notebook, which fetches npm packages' types, and asks `resolve` for each
 * node the cells import.
 */
export async function prepareRun(
  tools: CompileTools,
  source: string,
  resolve: ImportResolver
): Promise<PreparedRun> {
  const {problems, notices, built} = await checkNotebook(
    tools,
    source,
    resolve,
    async () => R_PARSED_WHEN_RUN
  );
  // A run takes every cell, so any error that stops one runs nothing. A type finding shows, and still
  // runs.
  if (built?.build.built === undefined || built.build.problems.some(checkStopsRun)) {
    return {kind: 'problems', problems, notices};
  }
  const plan = await planRun(
    {kind: 'checked', result: built.build},
    built.notebook,
    'left out',
    'every cell'
  );
  if (plan.kind === 'blocked') {
    const blocked: RunProblem = {
      cell: null,
      line: null,
      column: null,
      severity: 'error',
      message: plan.reason,
      language: null,
      code: RUN_BLOCKED_CODE
    };
    return {kind: 'problems', problems: [...problems, blocked], notices};
  }
  return {
    kind: 'run',
    cells: plan.cells,
    moduleUrlByPackage: [...plan.moduleUrlByPackage],
    files: built.notebook.lock.data ?? {},
    // Every code cell, so one the plan left out still reports as not run.
    reported: built.notebook.cells.flatMap(cell =>
      isTextCell(cell) ? [] : [{name: cell.name, language: cell.language}]
    ),
    problems,
    notices
  };
}
