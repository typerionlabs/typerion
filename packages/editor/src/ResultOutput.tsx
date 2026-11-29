import type {CellLanguage} from '@typerionlabs/format';
import {announce} from '@typerionlabs/ui';
import {useEffect, useId, useRef} from 'react';
import type {ComponentProps, ReactNode} from 'react';

import {HELD_OUTPUT} from '#/lib/controlAnchors.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';
import type {PreparedTemplate} from '#/types/reader.ts';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Types.
 */

type OutputLabel = {
  readonly flag: string;
  readonly description: string;
  readonly freshness?: string;
};

/*
 * Components.
 */

/** Labels retained output without changing its dimensions or dimming interactive controls. */
export function ResultOutput({
  cellName,
  run,
  reason,
  language,
  prepared,
  turn = 'not queued',
  label,
  className,
  children
}: {
  readonly cellName: string;
  readonly run: CellRun;
  readonly reason?: string | undefined;
  readonly language?: CellLanguage | undefined;
  readonly prepared?: PreparedTemplate | undefined;
  readonly turn?: CellTurn;
  /** Hidden when a reader has no output to label. */
  readonly label: 'heading' | 'overlay' | 'hidden';
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const descriptionId = useId();
  const state = describeResultOutput(run, reason, turn, language, prepared, label);
  const description = state?.description;
  const hasLabel = label !== 'hidden' && (state !== undefined || language !== 'md');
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
          className={cx(
            resultLabel,
            label === 'overlay' && overlayLabel,
            label === 'heading' && language === 'md' && textPreviewLabel
          )}
          title={description}
          aria-hidden="true"
          data-output-label
        >
          <span className={outputWord} data-output-word>
            Output
          </span>
          {state !== undefined && <span className={outputFlag}> · {state.flag}</span>}
        </span>
      )}
      {description !== undefined && (
        <span id={descriptionId} className={heardOnly}>
          {description}
        </span>
      )}
      {children}
    </section>
  );
}

/*
 * Styles.
 */

const result = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: 'output.gap',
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

const overlayLabel = css({
  position: 'absolute',
  insetBlockStart: 'none',
  insetInlineStart: 'none',
  width: 'fill',
  transform: 'translateY(-100%)',
  lineHeight: 'control'
});

const textPreviewLabel = css({
  position: 'absolute',
  insetBlockStart: 'none',
  insetInlineStart: 'output',
  maxWidth: 'calc(100% - 2 * {spacing.output})',
  lineHeight: 'control'
});

const heardOnly = css({srOnly: true});

/*
 * Hooks.
 */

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

function describeResultOutput(
  run: CellRun,
  reason: string | undefined,
  turn: CellTurn,
  language: CellLanguage | undefined,
  prepared: PreparedTemplate | undefined,
  label: ComponentProps<typeof ResultOutput>['label']
): OutputLabel | undefined {
  if (label === 'hidden') {
    return undefined;
  }
  if (!checkHasRetainedResult(run, language, prepared)) {
    return describeFirstOutput(run, turn, language);
  }
  if (run.status === 'running' || turn !== 'not queued') {
    return {flag: 'Updating…', description: 'The previous output stays visible while this cell runs.'};
  }
  const previous = describePreviousResult(run, reason);
  if (previous !== undefined) {
    return {flag: 'Previous result', description: `${previous} This is the previous output.`};
  }
  return describeChangedInputs(run.outdated, reason);
}

function describeFirstOutput(
  run: CellRun,
  turn: CellTurn,
  language: CellLanguage | undefined
): OutputLabel | undefined {
  if (language === 'md') {
    return undefined;
  }
  if (run.status === 'running' || turn !== 'not queued') {
    return {flag: 'Not ready', description: 'This cell is running for the first time.'};
  }
  return run.status === 'idle'
    ? {flag: 'Not run', description: 'Run this cell to make its output.'}
    : undefined;
}

function describeChangedInputs(
  inputs: CellRun['outdated'],
  reason: string | undefined
): OutputLabel | undefined {
  if (inputs === 'code' || reason === 'Code changed') {
    const description = 'This cell’s code changed since this output was made.';
    return {flag: 'Code changed', description, freshness: description};
  }
  if (inputs === undefined || inputs.length === 0) {
    return undefined;
  }
  const first = inputs[0]!;
  const more = inputs.length === 1 ? '' : ` and ${inputs.length - 1} more`;
  const action = inputs.every(input => input.kind === 'removed') ? 'removed' : 'changed';
  const description = inputs
    .map(input =>
      input.kind === 'removed'
        ? `Input cell ${input.name} was removed after this output was made.`
        : `Input cell ${input.name} changed since this output was made.`
    )
    .join(' ');
  return {flag: `${first.name}${more} ${action}`, description, freshness: description};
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
  if (language !== 'md' || run.logs.length > 0 || run.controls.length > 0 || run.display !== undefined) {
    return true;
  }
  return checkHasTextResult(run.text?.expressions, prepared);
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
