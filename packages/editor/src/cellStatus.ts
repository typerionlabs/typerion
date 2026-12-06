import type {CellLanguage} from '@typerionlabs/format';
import {LANGUAGES} from '@typerionlabs/format/languages';

import {checkCellProblemIsShownAsError, listNamedProblems} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';

/*
 * Types.
 */

/**
 * The status as a cell's header shows it: the full text, and a short form for phones. A short form
 * that is a `word` is always drawn whole, while a `timing` may clip to its number.
 */
export type CellStatus = {
  readonly text: string;
  readonly shortText: string;
  readonly shortKind: 'timing' | 'word';
  readonly tone: 'muted' | 'busy' | 'ok' | 'error';
  /** Where a press of a status that names something to fix goes: its first error, or the cell it waits on. */
  readonly goesTo?: 'first error' | 'waited-on cell';
  /**
   * Whether the status changes without being spoken. A run's progress and outcome are, since the
   * notebook speaks them once for the run, naming the cell. A reader browsing the header still reads it.
   */
  readonly isSilent?: boolean;
};

/*
 * Constants.
 */

const NOTICE_WORDS = {one: 'notice', many: 'notices'} as const;

/*
 * Helpers.
 */

/**
 * A cell's errors come first, since they stand before what its last run showed. Then a wait on an
 * erring cell above, which the last run left it out for. Otherwise the header reports the last run.
 */
export function computeCellStatus(
  problems: readonly CellProblem[],
  run: CellRun,
  edits: 'edited' | 'unedited',
  language: CellLanguage,
  turn: CellTurn = 'not queued'
): CellStatus {
  if (turn === 'requested') {
    return {text: 'Running…', shortText: 'Running…', shortKind: 'word', tone: 'busy', isSilent: true};
  }
  const errors = problems.filter(checkCellProblemIsShownAsError);
  if (errors.length > 0) {
    return computeErrorStatus(errors, language);
  }
  if (run.waitingOn !== undefined) {
    return {
      text: `Waiting on ${run.waitingOn}`,
      shortText: 'Waiting',
      shortKind: 'word',
      tone: 'muted',
      goesTo: 'waited-on cell',
      // The error that holds it is spoken once. Each cell it holds saying so would be a chorus.
      isSilent: true
    };
  }
  if (
    (run.status === 'failed' || run.status === 'skipped') &&
    run.stop !== 'stopped' &&
    run.waitingForFile !== undefined
  ) {
    return {text: 'Waiting for a file', shortText: 'Waiting', shortKind: 'word', tone: 'muted'};
  }
  if (turn === 'queued') {
    return {text: 'Running…', shortText: 'Running…', shortKind: 'word', tone: 'busy', isSilent: true};
  }
  return computeLastRunStatus(problems, run, edits);
}

/** "Type errors" only when a type checker found every one, since a missing package or a query isn't one. */
export function describeErrors(errors: readonly CellProblem[]): string {
  const noun = errors.every(problem => problem.isTypeError) ? 'type error' : 'error';
  return errors.length === 1 ? `1 ${noun}` : `${errors.length} ${noun}s`;
}

/** Advisory findings stay distinct from errors that stop execution. */
export function describeNotices(count: number): string {
  return `${count} ${count === 1 ? NOTICE_WORDS.one : NOTICE_WORDS.many}`;
}

/** A data cell's errors are its values that don't fit, so its header names them so and goes to the first. */
function computeErrorStatus(errors: readonly CellProblem[], language: CellLanguage): CellStatus {
  if (LANGUAGES[language].kind === 'data') {
    return {
      text: errors.length === 1 ? '1 value doesn’t fit' : `${errors.length} values don’t fit`,
      shortText: `${errors.length} to fix`,
      shortKind: 'word',
      tone: 'error',
      goesTo: 'first error'
    };
  }
  return {
    text: describeErrors(errors),
    shortText: errors.length === 1 ? '1 error' : `${errors.length} errors`,
    shortKind: 'word',
    tone: 'error'
  };
}

function computeLastRunStatus(
  problems: readonly CellProblem[],
  run: CellRun,
  edits: 'edited' | 'unedited'
): CellStatus {
  const notice = computeNoticeStatus(problems, run.status);
  if (notice !== undefined) {
    return notice;
  }
  switch (run.status) {
    case 'idle':
      return {text: 'Not run', shortText: 'Not run', shortKind: 'word', tone: 'muted', isSilent: true};
    case 'running':
      return {text: 'Running…', shortText: 'Running…', shortKind: 'word', tone: 'busy', isSilent: true};
    case 'failed':
      if (run.stop === 'stopped') {
        const seconds = Math.round((run.durationMs ?? 0) / 1000);
        return {text: `Stopped after ${seconds} s.`, shortText: 'Stopped', shortKind: 'word', tone: 'error'};
      }
      return {text: 'Failed', shortText: 'Failed', shortKind: 'word', tone: 'error', isSilent: true};
    case 'skipped':
      return {text: 'Skipped', shortText: 'Skipped', shortKind: 'word', tone: 'muted', isSilent: true};
    case 'finished':
      return computeFinishedRunStatus(run, edits);
  }
}

function computeNoticeStatus(
  problems: readonly CellProblem[],
  status: CellRun['status']
): CellStatus | undefined {
  if (status !== 'idle' && status !== 'finished') {
    return undefined;
  }
  const count = listNamedProblems(problems).length;
  if (count === 0) {
    return undefined;
  }
  const text = describeNotices(count);
  return {text, shortText: text, shortKind: 'word', tone: 'muted'};
}

function computeFinishedRunStatus(run: CellRun, edits: 'edited' | 'unedited'): CellStatus {
  const milliseconds = `${Math.round(run.durationMs ?? 0)} ms`;
  return {
    text: `Ran in ${milliseconds}`,
    shortText: milliseconds,
    shortKind: 'timing',
    tone: edits === 'edited' || run.outdated !== undefined ? 'muted' : 'ok',
    isSilent: true
  };
}
