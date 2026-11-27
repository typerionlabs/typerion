import type {CellLanguage} from '@typerionlabs/format';
import {useId} from 'react';
import type {ReactNode} from 'react';

import {HELD_OUTPUT} from '#/lib/controlAnchors.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';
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
  readonly label: 'heading' | 'overlay';
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const descriptionId = useId();
  const description = describeResultOutput(run, reason, turn, language, prepared);
  return (
    <section
      className={cx(result, className)}
      aria-label={`Output of cell ${cellName}`}
      aria-describedby={description === undefined ? undefined : descriptionId}
      {...HELD_OUTPUT}
    >
      {(description !== undefined || label === 'heading') && (
        <span
          id={descriptionId}
          className={cx(resultLabel, label === 'overlay' && overlayLabel)}
          title={description}
        >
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
  minWidth: 'none'
});

const resultLabel = css({
  display: 'block',
  minWidth: 'none',
  fontSize: 'caption',
  color: 'text.muted',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis'
});

const overlayLabel = css({
  position: 'absolute',
  insetBlockStart: 'none',
  insetInlineStart: 'output',
  maxWidth: 'calc(100% - 2 * {spacing.output})',
  transform: 'translateY(-50%)',
  backgroundColor: 'surface'
});

/*
 * Helpers.
 */

function describeResultOutput(
  run: CellRun,
  reason: string | undefined,
  turn: CellTurn,
  language: CellLanguage | undefined,
  prepared: PreparedTemplate | undefined
): string | undefined {
  if (!checkHasRetainedResult(run, language, prepared)) {
    return undefined;
  }
  if (run.status === 'running' || turn !== 'not queued') {
    return 'Replacing previous result…';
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
