import type {ReactNode} from 'react';

import {HELD_OUTPUT} from '#/lib/controlAnchors.ts';
import LiveResultLabel from '#/LiveResultLabel.tsx';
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
  readonly turn?: CellTurn;
  readonly label: 'heading' | 'overlay';
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const hasLiveResult =
    run.completedRevision > 0 || run.hasRecordedResult || run.status === 'running' || turn !== 'not queued';
  const pendingLabel = label === 'heading' ? <span className={resultLabel}>Output</span> : undefined;
  return (
    <section className={cx(result, className)} aria-label={`Output of cell ${cellName}`} {...HELD_OUTPUT}>
      {hasLiveResult ? (
        <LiveResultLabel
          run={run}
          reason={reason}
          textSource={textSource}
          prepared={prepared}
          turn={turn}
          label={label}
          className={resultLabel}
        />
      ) : (
        pendingLabel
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
