import {lazy, Suspense, useId, useState} from 'react';
import type {ReactNode} from 'react';

import {HELD_OUTPUT} from '#/lib/controlAnchors.ts';
import type {CellRun} from '#/runStates.ts';
import type {PreparedTemplate} from '#/types/reader.ts';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const LiveResultLabel = lazy(() =>
  import('#/LiveResultLabel.tsx').then(module => ({default: module.LiveResultLabel}))
);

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
  const [description, setDescription] = useState<string>();
  const hasLiveResult = run.completedRevision > 0 && !run.isRecorded;
  const shownDescription = hasLiveResult ? description : undefined;
  const pendingLabel = label === 'heading' ? <span className={resultLabel}>Output</span> : undefined;
  return (
    <section
      className={cx(result, className)}
      aria-label={`Output of cell ${cellName}`}
      aria-describedby={shownDescription === undefined ? undefined : descriptionId}
      {...HELD_OUTPUT}
      data-outdated={shownDescription === undefined ? undefined : ''}
    >
      {hasLiveResult ? (
        <Suspense fallback={pendingLabel}>
          <LiveResultLabel
            run={run}
            reason={reason}
            textSource={textSource}
            prepared={prepared}
            turn={turn}
            label={label}
            className={resultLabel}
            descriptionId={descriptionId}
            onDescription={setDescription}
          />
        </Suspense>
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
