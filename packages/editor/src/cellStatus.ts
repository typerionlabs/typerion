import type {CellProblem} from '#/cellProblems.ts';
import type {CellRun} from '#/runStates.ts';

/*
 * Types.
 */

/** The status as a cell's header shows it: the full text, and a short form for phones. */
export type CellStatus = {
  readonly text: string;
  readonly shortText: string;
  readonly tone: 'muted' | 'busy' | 'ok' | 'error';
};

/*
 * Helpers.
 */

/** Type errors come first, since they block running. Otherwise the header reports the last run. */
export function computeCellStatus(
  problems: readonly CellProblem[],
  run: CellRun,
  edits: 'edited' | 'unedited'
): CellStatus {
  const errorCount = problems.filter(problem => problem.severity === 'error').length;
  if (errorCount > 0) {
    return {
      text: errorCount === 1 ? '1 type error' : `${errorCount} type errors`,
      shortText: errorCount === 1 ? '1 error' : `${errorCount} errors`,
      tone: 'error'
    };
  }
  if (
    (run.status === 'failed' || run.status === 'skipped') &&
    run.stop !== 'stopped' &&
    run.waitingForFile !== undefined
  ) {
    return {text: 'Waiting for a file', shortText: 'Waiting', tone: 'muted'};
  }
  switch (run.status) {
    case 'idle':
      return {text: 'Not run', shortText: 'Not run', tone: 'muted'};
    case 'running':
      return {text: 'Running…', shortText: 'Running…', tone: 'busy'};
    case 'failed':
      if (run.stop === 'stopped') {
        const seconds = Math.round((run.durationMs ?? 0) / 1000);
        return {text: `Stopped after ${seconds} s.`, shortText: 'Stopped', tone: 'error'};
      }
      return {text: 'Failed', shortText: 'Failed', tone: 'error'};
    case 'skipped':
      return {text: 'Skipped', shortText: 'Skipped', tone: 'muted'};
    case 'finished': {
      const milliseconds = `${Math.round(run.durationMs ?? 0)} ms`;
      if (edits === 'edited') {
        return {text: `Ran in ${milliseconds}, edited since`, shortText: 'Edited', tone: 'muted'};
      }
      return {text: `Ran in ${milliseconds}`, shortText: milliseconds, tone: 'ok'};
    }
  }
}
