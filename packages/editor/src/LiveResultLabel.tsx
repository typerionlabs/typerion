import {useId, useLayoutEffect, useRef} from 'react';

import type {CellRun} from '#/runStates.ts';
import type {PreparedTemplate} from '#/types/reader.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * Names retained output while its content stays mounted.
 * @sideEffect Sets its output region's accessible description and outdated mark.
 */
export default function LiveResultLabel({
  run,
  reason,
  textSource,
  prepared,
  turn,
  label,
  className
}: {
  readonly run: CellRun;
  readonly reason: string | undefined;
  readonly textSource: string | undefined;
  readonly prepared: PreparedTemplate | undefined;
  readonly turn: 'queued' | 'not queued';
  readonly label: 'heading' | 'overlay';
  readonly className: string;
}) {
  const labelRef = useRef<HTMLSpanElement>(null);
  const descriptionId = useId();
  const isPending = run.status === 'running' || turn === 'queued';
  const pendingReason = isPending ? 'Replacing previous result…' : undefined;
  const description = describeResultOutput(run, reason, pendingReason, textSource, prepared);
  const defaultLabel = label === 'heading' ? 'Output' : undefined;
  useLayoutEffect(() => {
    const output = labelRef.current?.parentElement;
    if (output === undefined || output === null) {
      throw new Error('The result label needs its output region.');
    }
    if (description === undefined) {
      output.removeAttribute('aria-describedby');
      output.removeAttribute('data-outdated');
    } else {
      output.setAttribute('aria-describedby', descriptionId);
      output.setAttribute('data-outdated', '');
    }
    return () => {
      output.removeAttribute('aria-describedby');
      output.removeAttribute('data-outdated');
    };
  }, [description, descriptionId]);
  return (
    <span
      ref={labelRef}
      id={descriptionId}
      className={`${className} ${liveLabel}`}
      data-placement={label}
      title={description}
    >
      {description ?? defaultLabel}
    </span>
  );
}

/*
 * Styles.
 */

const liveLabel = css({
  '&[data-placement=overlay]': {
    position: 'absolute',
    insetBlockStart: 'none',
    insetInlineStart: 'output',
    maxWidth: 'calc(100% - 2 * {spacing.output})',
    transform: 'translateY(-50%)',
    backgroundColor: 'surface'
  }
});

/*
 * Helpers.
 */

function describeResultOutput(
  run: CellRun,
  reason: string | undefined,
  pendingReason: string | undefined,
  textSource: string | undefined,
  prepared: PreparedTemplate | undefined
): string | undefined {
  if (!checkHasRetainedResult(run, textSource, prepared)) {
    return undefined;
  }
  if (pendingReason !== undefined) {
    return pendingReason;
  }
  const outdated = describeEarlierResult(run, reason);
  if (outdated === 'Source changed since this ran') {
    return 'Edited since last run';
  }
  return outdated === undefined ? undefined : `From an earlier run · ${outdated}`;
}

/** Prose can render its current source without using any previous run values. */
function checkHasRetainedResult(
  run: CellRun,
  textSource: string | undefined,
  prepared: PreparedTemplate | undefined
): boolean {
  const hasOutput = checkHasCodeOutput(run);
  if (run.completedRevision === 0 && !hasOutput && run.text === undefined) {
    return false;
  }
  if (textSource === undefined || hasOutput) {
    return true;
  }
  return checkHasTextResult(run.text?.expressions, prepared);
}

function checkHasCodeOutput(run: CellRun): boolean {
  return (
    run.logs.length > 0 || run.exports.length > 0 || run.controls.length > 0 || run.display !== undefined
  );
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

function describeEarlierResult(run: CellRun, reason: string | undefined): string | undefined {
  if (run.waitingOn !== undefined) {
    return `Waiting on ${run.waitingOn}`;
  }
  if (run.status === 'failed') {
    return run.stop === 'stopped' ? 'Run stopped' : 'Last run failed';
  }
  if (run.status === 'skipped') {
    return `Waiting on ${run.blockedBy ?? 'an input'}`;
  }
  return run.outdated ?? reason;
}
