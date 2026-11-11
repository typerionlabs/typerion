/*
 * What `typerion-run` reports: each cell's outcome, in cell order, with its error, logs, export previews
 * and what it shows, from the events the host page kept, and the check's problems. As JSON for an agent,
 * or one line a cell for a person.
 */

import {formatProblems} from '@typerionlabs/compiler/check';
import type {Problem} from '@typerionlabs/compiler/check';
import type {CellLanguage} from '@typerionlabs/format';
import type {LogLevel} from '@typerionlabs/runtime';

import type {RefusedHost} from '#/localNetwork.ts';
import type {ReportedCell} from '#/prepareRun.ts';
import type {MissingPackage, RunEvent} from '#/runEvents.ts';

/*
 * Types.
 */

/**
 * `finished`, `failed` or `skipped`, as the runtime said. `timed-out` for a cell the run's time ran out
 * on, and `not-run` for one the run never reached.
 */
export type CellStatus = 'finished' | 'failed' | 'skipped' | 'timed-out' | 'not-run';

/**
 * One cell, in the shape `--json` prints, which is a contract. Fields are `null` rather than absent so
 * every object has every key.
 */
export type CellReport = {
  readonly name: string;
  readonly language: CellLanguage;
  readonly status: CellStatus;
  readonly durationMs: number | null;
  readonly error: string | null;
  /** The package a failed cell couldn't load or install, when the runtime named one. */
  readonly missingPackage: MissingPackage | null;
  /** The cell above whose failure or skip kept this one from running. */
  readonly blockedBy: string | null;
  readonly logs: readonly {readonly level: LogLevel; readonly text: string}[];
  /** Older log entries the runtime left out. */
  readonly logsOmitted: number;
  /** Each export's preview, as the editor's inspector first shows it. */
  readonly values: readonly {readonly name: string; readonly preview: string}[];
  /** The kind of figure the cell shows, such as `vega-lite` or `table`. */
  readonly display: string | null;
};

export type RunReport = {
  readonly notebook: string;
  /** Every cell finished, with no error problem and nothing thrown outside a cell. */
  readonly ok: boolean;
  readonly durationMs: number;
  readonly problems: readonly Problem[];
  readonly cells: readonly CellReport[];
  /** Errors thrown outside any cell, such as in a view's own code after it rendered. */
  readonly uncaught: readonly string[];
  /** Hosts whose requests the run refused, which the browser reports to the cell as a network error. */
  readonly refusedHosts: readonly RefusedHost[];
};

/*
 * Constants.
 */

const REFUSAL_REASONS: Readonly<Record<RefusedHost['reason'], string>> = {
  'local-address': 'it is on this machine or its network',
  unresolved: "its name didn't resolve, so the run couldn't check it"
};

/*
 * Helpers.
 */

/** The report of a run that went, from its cells and the events the page kept. */
export function computeRunReport(run: {
  readonly notebook: string;
  readonly problems: readonly Problem[];
  readonly cells: readonly ReportedCell[];
  readonly events: readonly RunEvent[];
  readonly durationMs: number;
  readonly isTimedOut: boolean;
  readonly refusedHosts: readonly RefusedHost[];
}): RunReport {
  const cells = run.cells.map(cell => computeCellReport(cell, run.events, run.isTimedOut));
  const uncaught = run.events.flatMap(event => (event.type === 'uncaught' ? [event.error] : []));
  return {
    notebook: run.notebook,
    ok: uncaught.length === 0 && cells.every(cell => cell.status === 'finished'),
    durationMs: run.durationMs,
    problems: run.problems,
    cells,
    uncaught,
    refusedHosts: run.refusedHosts
  };
}

/** The report of a notebook with an error, or whose run couldn't be planned, which ran nothing. */
export function computeProblemsReport(notebook: string, problems: readonly Problem[]): RunReport {
  return {notebook, ok: false, durationMs: 0, problems, cells: [], uncaught: [], refusedHosts: []};
}

/**
 * The report as lines a person reads. A notebook that ran nothing reads as `typerion-check` prints it.
 * One that ran lists its warnings, each cell and how it ended, each uncaught error, each host whose
 * requests it refused, then a summary.
 */
export function formatRunReport(report: RunReport): string {
  if (report.cells.length === 0 && report.problems.length > 0) {
    return `${formatProblems(report.notebook, report.problems)}\nNothing ran.`;
  }
  const warnings =
    report.problems.length > 0 ? formatProblems(report.notebook, report.problems).split('\n') : [];
  const cells = report.cells.map(formatCell);
  const uncaught = report.uncaught.map(error => `uncaught ${readErrorLine(error)}`);
  const refused = report.refusedHosts.map(
    ({host, reason}) => `refused requests to ${host}: ${REFUSAL_REASONS[reason]}`
  );
  const finished = report.cells.filter(cell => cell.status === 'finished').length;
  const summary = `${finished} of ${report.cells.length} cells finished in ${report.notebook}.`;
  return [...warnings, ...cells, ...uncaught, ...refused, summary].join('\n');
}

function computeCellReport(cell: ReportedCell, events: readonly RunEvent[], isTimedOut: boolean): CellReport {
  const own = events.filter(event => event.type !== 'uncaught' && event.name === cell.name);
  const logEvents = own.flatMap(event => (event.type === 'cell-log' ? [event] : []));
  const end = own.findLast(event => event.type !== 'cell-log');
  return {
    name: cell.name,
    language: cell.language,
    ...computeOutcome(end, isTimedOut),
    logs: logEvents.flatMap(event => event.entries),
    logsOmitted: logEvents.reduce((sum, event) => sum + event.omitted, 0)
  };
}

/** How a cell ended, from its last event other than a log, or the lack of one. */
function computeOutcome(
  end: RunEvent | undefined,
  isTimedOut: boolean
): Omit<CellReport, 'name' | 'language' | 'logs' | 'logsOmitted'> {
  const none = {
    durationMs: null,
    error: null,
    missingPackage: null,
    blockedBy: null,
    values: [],
    display: null
  };
  if (end?.type === 'cell-finished') {
    const durationMs = Math.round(end.durationMs);
    return {status: 'finished', ...none, durationMs, values: end.exports, display: end.display ?? null};
  }
  if (end?.type === 'cell-failed') {
    return {
      status: 'failed',
      ...none,
      durationMs: Math.round(end.durationMs),
      error: end.error,
      missingPackage: end.package
    };
  }
  if (end?.type === 'cell-skipped') {
    return {status: 'skipped', ...none, blockedBy: end.blockedBy};
  }
  return {status: isTimedOut ? 'timed-out' : 'not-run', ...none};
}

function formatCell(cell: CellReport): string {
  switch (cell.status) {
    case 'finished':
      return `${cell.name} finished in ${cell.durationMs ?? 0} ms`;
    case 'failed':
      return `${cell.name} failed: ${readErrorLine(cell.error ?? '')}`;
    case 'skipped':
      return `${cell.name} skipped, since ${cell.blockedBy ?? 'a cell above'} didn't finish`;
    case 'timed-out':
      return `${cell.name} timed out`;
    case 'not-run':
      return `${cell.name} didn't run`;
  }
}

/** An error's first line, which names it, without the stack below. */
function readErrorLine(error: string): string {
  return error.split('\n', 1)[0] ?? '';
}
