import type {CellLanguage} from '@typerionlabs/format';
import {LANGUAGES} from '@typerionlabs/format/languages';
import type {RuntimeLoad} from '@typerionlabs/runtime';
import {announce, SweepLine} from '@typerionlabs/ui';
import {useEffect, useId, useRef} from 'react';
import type {ReactNode} from 'react';

import {HELD_OUTPUT} from '#/lib/controlAnchors.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';
import type {PreparedTemplate} from '#/types/reader.ts';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Types.
 */

export type OutputProps = {
  readonly cellName: string;
  readonly run: CellRun;
  readonly reason?: string | undefined;
  readonly language?: CellLanguage | undefined;
  readonly prepared?: PreparedTemplate | undefined;
  readonly turn?: CellTurn;
  readonly runtimeLoad?: RuntimeLoad;
  readonly className?: string;
  readonly children: ReactNode;
};

type OutputLabel = {
  readonly flag: string;
  readonly description: string;
  readonly freshness?: string;
  /** The result will update, including a recorded result awaiting its engine or first reach. */
  readonly isPending?: boolean;
  /** An editor's cell header already says it, so its caption says only "Output". */
  readonly isInHeader?: boolean;
};

/*
 * Constants.
 */

const UPDATING_OUTPUT: OutputLabel = {
  flag: 'Updating…',
  description: 'The previous output stays visible while this cell runs.',
  isPending: true
};

/*
 * Components.
 */

/**
 * Shares output identity, retained-result descriptions and announcements across both label forms. An
 * editor's `result` caption says a run in words. A reader's `state` caption leaves a run to a sweep
 * along the card's line above the output, and keeps words for a state that needs them.
 */
export function OutputFrame({
  cellName,
  run,
  reason,
  language,
  prepared,
  turn = 'not queued',
  runtimeLoad,
  hasOutput = true,
  caption,
  captionClassName,
  className,
  children
}: OutputProps & {
  readonly hasOutput?: boolean;
  readonly caption: 'result' | 'state';
  readonly captionClassName?: string;
}) {
  const descriptionId = useId();
  const state = hasOutput
    ? describeResultOutput(run, reason, turn, language, prepared, runtimeLoad)
    : undefined;
  const description = useLoadingDescription(cellName, run, state?.description);
  const content = hasOutput ? 'shown' : 'empty';
  const {flag, hasLabel, sweep} = computeOutputSigns(state, caption, language, content);
  useSpokenFreshness(cellName, state?.freshness);
  return (
    <section
      className={cx(result, className)}
      aria-label={`Output of cell ${cellName}`}
      aria-describedby={description === undefined ? undefined : descriptionId}
      {...HELD_OUTPUT}
    >
      {hasLabel && (
        <span
          className={cx(resultLabel, captionClassName)}
          title={state?.description}
          aria-hidden="true"
          data-output-label
        >
          <span className={outputWord} data-output-word>
            Output
          </span>
          {flag !== undefined && <span className={outputFlag}> · {flag}</span>}
        </span>
      )}
      <OutputSweep sweep={sweep} />
      <span id={descriptionId} className={heardOnly}>
        {description}
      </span>
      {children}
    </section>
  );
}

/** The line a slow run sweeps, on a reader's card. */
function OutputSweep({sweep}: {readonly sweep: 'none' | 'resting' | 'running'}) {
  if (sweep === 'none') {
    return undefined;
  }
  return <SweepLine isRunning={sweep === 'running'} className={sweepPlace} />;
}

/*
 * Styles.
 */

/** Its caller spaces what it holds, as a reader's card divides its sections and Edit's pane gaps them. */
const result = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  minWidth: 'none'
});

const resultLabel = css({
  display: 'flex',
  minWidth: 'none',
  fontSize: 'caption',
  color: 'text.muted',
  whiteSpace: 'nowrap'
});

const outputWord = css({flexShrink: 0});
const outputFlag = css({
  whiteSpace: 'pre',
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis'
});

const heardOnly = css({srOnly: true});

/** Over the line at the output's top edge, across the card's content. */
const sweepPlace = css({insetBlockStart: 'none', insetInline: 'output', zIndex: 'lifted'});

/*
 * Hooks.
 */

/** @sideEffect Announces only engine-phase or package-name changes, never counter ticks. */
function useLoadingDescription(cellName: string, run: CellRun, resultDescription: string | undefined) {
  const loading = readActiveLoading(run);
  const detail = loading?.description;
  const description = appendLoadingDetail(resultDescription, detail);
  const speech = loading?.speech;
  const identity = loading?.identity;
  const heard = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (speech !== undefined && identity !== heard.current) {
      announce(`Cell ${cellName}. ${speech}`);
    }
    heard.current = identity;
  }, [cellName, identity, speech]);
  return description;
}

/**
 * Run progress and outcomes already use the page announcer. Source changes have no runtime message.
 * @sideEffect Speaks changed inputs through the same page announcer.
 */
function useSpokenFreshness(cellName: string, freshness: string | undefined): void {
  const heard = useRef(freshness);
  useEffect(() => {
    if (freshness !== undefined && freshness !== heard.current) {
      announce(`Cell ${cellName}. ${freshness}`);
    }
    heard.current = freshness;
  }, [cellName, freshness]);
}

/*
 * Helpers.
 */

function readActiveLoading(run: CellRun): CellRun['loading'] {
  if (run.status !== 'running' || run.stop !== 'none') {
    return undefined;
  }
  return run.loading;
}

function appendLoadingDetail(result: string | undefined, loading: string | undefined): string | undefined {
  if (result === undefined) {
    return loading;
  }
  if (loading === undefined) {
    return result;
  }
  return `${result} ${loading}`;
}

/**
 * What the output shows of its state: a flag in words, and on a reader's card, a sweep that runs while
 * the cell does.
 */
function computeOutputSigns(
  state: OutputLabel | undefined,
  caption: 'result' | 'state',
  language: CellLanguage | undefined,
  content: 'shown' | 'empty'
): {flag: string | undefined; hasLabel: boolean; sweep: 'none' | 'resting' | 'running'} {
  if (caption === 'result') {
    const hasLabel = content === 'shown' && (state !== undefined || !checkIsTextLanguage(language));
    return {flag: readEditorFlag(state), hasLabel, sweep: 'none'};
  }
  const flag = state?.isPending === true ? undefined : state?.flag;
  return {flag, hasLabel: flag !== undefined, sweep: readSweep(state, language, content)};
}

function readEditorFlag(state: OutputLabel | undefined): string | undefined {
  return state?.isInHeader === true ? undefined : state?.flag;
}

/** Fresh prose has no line. Pending retained prose gets the same zero-height cue as a card. */
function readSweep(
  state: OutputLabel | undefined,
  language: CellLanguage | undefined,
  content: 'shown' | 'empty'
): 'none' | 'resting' | 'running' {
  if (content === 'empty') {
    return 'none';
  }
  if (state?.isPending === true) {
    return 'running';
  }
  return checkIsTextLanguage(language) ? 'none' : 'resting';
}

function describeResultOutput(
  run: CellRun,
  reason: string | undefined,
  turn: CellTurn,
  language: CellLanguage | undefined,
  prepared: PreparedTemplate | undefined,
  runtimeLoad: RuntimeLoad | undefined
): OutputLabel | undefined {
  if (!checkHasRetainedResult(run, language, prepared)) {
    return describeFirstOutput(run, turn, language);
  }
  if (run.status === 'running' || turn !== 'not queued') {
    return UPDATING_OUTPUT;
  }
  const previous = describePreviousResult(run, reason);
  if (previous !== undefined) {
    return {flag: 'Previous result', description: `${previous} This is the previous output.`};
  }
  const replacement =
    run.hasRecordedResult && run.error === undefined && runtimeLoad !== 'unreachable'
      ? 'automatic'
      : 'manual';
  return describeChangedInputs(run.outdated, reason, replacement);
}

function describeFirstOutput(
  run: CellRun,
  turn: CellTurn,
  language: CellLanguage | undefined
): OutputLabel | undefined {
  if (checkIsTextLanguage(language)) {
    return undefined;
  }
  if (run.status === 'running' || turn !== 'not queued') {
    return {flag: 'Not ready', description: 'This cell is running for the first time.', isPending: true};
  }
  return run.status === 'idle'
    ? {flag: 'Not run', description: 'Run this cell to make its output.', isInHeader: true}
    : undefined;
}

function describeChangedInputs(
  inputs: CellRun['outdated'],
  reason: string | undefined,
  replacement: 'automatic' | 'manual'
): OutputLabel | undefined {
  if (inputs === 'code' || reason === 'Code changed') {
    const description = 'This cell’s code changed since this output was made.';
    return {flag: 'Code changed', description, freshness: description};
  }
  if (inputs === undefined || inputs.length === 0) {
    return undefined;
  }
  const changed = inputs.filter(input => input.kind !== 'clock');
  if (changed.length === 0) {
    return replacement === 'automatic'
      ? UPDATING_OUTPUT
      : {flag: 'Previous result', description: 'This is the previous output.'};
  }
  return describeInputChanges(changed, replacement);
}

function describeInputChanges(
  changed: Exclude<CellRun['outdated'], string | undefined>,
  replacement: 'automatic' | 'manual'
): OutputLabel {
  const first = changed[0]!;
  const more = changed.length === 1 ? '' : ` and ${changed.length - 1} more`;
  const action = changed.every(input => input.kind === 'removed') ? 'removed' : 'changed';
  const description = changed
    .map(input =>
      input.kind === 'removed'
        ? `Input cell ${input.name} was removed after this output was made.`
        : `Input cell ${input.name} changed since this output was made.`
    )
    .join(' ');
  return {
    flag: `${first.name}${more} ${action}`,
    description,
    freshness: description,
    isPending: replacement === 'automatic' && changed.every(input => input.kind === 'changed')
  };
}

/** Prose can render its current source without using any previous run values. */
function checkHasRetainedResult(
  run: CellRun,
  language: CellLanguage | undefined,
  prepared: PreparedTemplate | undefined
): boolean {
  if (run.completedRevision === 0 && !run.hasRecordedResult) {
    return false;
  }
  if (
    !checkIsTextLanguage(language) ||
    run.logs.length > 0 ||
    run.controls.length > 0 ||
    run.display !== undefined
  ) {
    return true;
  }
  return checkHasTextResult(run.text?.expressions, prepared);
}

function checkIsTextLanguage(language: CellLanguage | undefined): boolean {
  return language !== undefined && LANGUAGES[language].kind === 'text';
}

function checkHasTextResult(
  expressions: readonly string[] | undefined,
  prepared: PreparedTemplate | undefined
): boolean {
  if (expressions === undefined) {
    return false;
  }
  if (prepared === undefined) {
    return expressions.length > 0;
  }
  return prepared.slots.some(slot => checkHasResultExpression(slot, expressions));
}

function checkHasResultExpression(
  slot: PreparedTemplate['slots'][number],
  expressions: readonly string[]
): boolean {
  if ('value' in slot) {
    return expressions.includes(slot.value.expression);
  }
  if ('formula' in slot) {
    return slot.formula.expressions.some(value => expressions.includes(value.expression));
  }
  if ('diagram' in slot || 'attribute' in slot) {
    const parts = 'diagram' in slot ? slot.diagram.parts : slot.attribute.parts;
    return parts.some(part => typeof part !== 'string' && expressions.includes(part.expression));
  }
  return false;
}

function describePreviousResult(run: CellRun, reason: string | undefined): string | undefined {
  if (run.waitingOn !== undefined) {
    return `This cell is waiting on input cell ${run.waitingOn}.`;
  }
  if (run.waitingForFile !== undefined) {
    return 'Choose a file to run again.';
  }
  if (run.status === 'failed') {
    return run.stop === 'stopped' ? 'The last run was stopped.' : 'The last run failed.';
  }
  if (run.status === 'skipped') {
    return `The last run was skipped because ${run.blockedBy ?? 'an input'} did not finish.`;
  }
  return reason === 'Fix errors to run again' ? 'Fix this cell’s errors to run again.' : undefined;
}
