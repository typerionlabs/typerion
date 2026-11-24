import {useEffect, useId, useState} from 'react';
import type {ReactNode} from 'react';

import {HELD_OUTPUT} from '#/lib/controlAnchors.ts';
import type {CellRun} from '#/runStates.ts';
import {BUSY_DELAY_MS} from '#/statusSettler.ts';
import type {PreparedTemplate} from '#/types/reader.ts';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Labels retained output without changing its dimensions or dimming interactive controls. */
export function ResultOutput({
  cellName,
  run,
  reason,
  textSource,
  prepared,
  turn = 'not queued',
  label,
  className,
  children
}: {
  readonly cellName: string;
  readonly run: CellRun;
  readonly reason?: string | undefined;
  readonly textSource?: string | undefined;
  readonly prepared?: PreparedTemplate | undefined;
  readonly turn?: 'queued' | 'not queued';
  readonly label: 'heading' | 'overlay';
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const descriptionId = useId();
  const isPending = (run.status === 'running' || turn === 'queued') && run.completedRevision > 0;
  const pendingReason = useHasSlowRun(isPending) ? 'Running again' : undefined;
  const description = describeResultOutput(run, reason, pendingReason, textSource, prepared);
  return (
    <section
      className={cx(result, className)}
      aria-label={`Output of cell ${cellName}`}
      aria-describedby={description === undefined ? undefined : descriptionId}
      {...HELD_OUTPUT}
      data-outdated={description === undefined ? undefined : ''}
    >
      {(description !== undefined || label === 'heading') && (
        <span id={descriptionId} className={resultLabel} data-placement={label} title={description}>
          {description ?? 'Output'}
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
  minWidth: 'none',
  '&[data-outdated]': {
    outlineWidth: 'control',
    outlineStyle: 'dashed',
    outlineColor: 'text.muted',
    outlineOffset: 'calc(-1 * {borderWidths.control})'
  }
});

const resultLabel = css({
  display: 'block',
  minWidth: 'none',
  fontSize: 'caption',
  color: 'text.muted',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  '&[data-placement=overlay]': {
    position: 'absolute',
    insetBlockStart: 'none',
    insetInlineStart: 'output',
    maxWidth: 'calc(100% - 2 * {spacing.output})',
    transform: 'translateY(-50%)',
    backgroundColor: 'surface',
    visibility: 'hidden',
    '[data-outdated] > &': {visibility: 'visible'}
  }
});

/*
 * Hooks.
 */

/** @sideEffect Delays a replacement mark and cancels it when a quick run finishes. */
function useHasSlowRun(isPending: boolean): boolean {
  const [pending, setPending] = useState({isPending, isSlow: false});
  if (pending.isPending !== isPending) {
    setPending({isPending, isSlow: false});
  }
  useEffect(() => {
    if (!isPending) {
      return;
    }
    const timer = window.setTimeout(() => setPending({isPending, isSlow: true}), BUSY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isPending]);
  return isPending && pending.isSlow;
}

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
  const outdated = describeEarlierResult(run, reason) ?? pendingReason;
  return outdated === undefined ? undefined : `From an earlier run · ${outdated}`;
}

/** Prose can render its current source without using any previous run values. */
function checkHasRetainedResult(
  run: CellRun,
  textSource: string | undefined,
  prepared: PreparedTemplate | undefined
): boolean {
  if (run.completedRevision === 0 || run.isRecorded) {
    return false;
  }
  if (
    textSource === undefined ||
    run.logs.length > 0 ||
    run.controls.length > 0 ||
    run.display !== undefined
  ) {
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
