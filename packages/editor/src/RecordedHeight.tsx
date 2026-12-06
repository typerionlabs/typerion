import {computeRecordedPictureQuery} from '@typerionlabs/format/recorded-picture-widths';
import type {RecordedCellSizing} from '@typerionlabs/runtime/recording';
import {Spinner} from '@typerionlabs/ui';

import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

export type FrameSizing = NonNullable<RecordedCellSizing['view']>;

/*
 * Constants.
 */

const DRAWING_PENDING_LABEL = 'Loading the view…';

/** An iframe's viewport uses whole CSS pixels even when its host column has a fractional width. */
const FRAME_VIEWPORT_WIDTH_CSS = 'round(nearest, 100cqw, 1px)';
const VIEWPORT_ROUNDING_OFFSET_PX = 0.5;

/*
 * Components.
 */

/**
 * Holds a frame's box at its recorded height for the box's own width, from the server's paint on, so the
 * page under it stays still when the frame draws. It sits in the grid cell the frame stretches across,
 * so its own width is the frame's.
 */
export function RecordedHeight({
  sizingKey,
  sizing,
  reportedHeight
}: {
  sizingKey: string;
  sizing: FrameSizing | undefined;
  /** The height the frame itself reported, which takes over from the recorded one. */
  reportedHeight: number | undefined;
}) {
  if (sizing === undefined || reportedHeight !== undefined) {
    return undefined;
  }
  return (
    <>
      <style>{computeSizingCss(sizing, `[data-recorded-height=${JSON.stringify(sizingKey)}]`)}</style>
      <div className={column}>
        <div data-recorded-height={sizingKey} />
      </div>
    </>
  );
}

/** A quiet wait inside the result's existing reservation, including when scripts are unavailable. */
export function DrawingPending() {
  return (
    <div className={pending} role="status" aria-label={DRAWING_PENDING_LABEL}>
      <Spinner />
    </div>
  );
}

/**
 * A saved picture taken at a few box widths draws nothing in a box far from all of them, so the pending
 * form shows there instead of an empty box. It sits in the grid cell the picture fills.
 */
export function PendingBetweenCaptures({widths}: {widths: readonly number[] | undefined}) {
  if (widths === undefined) {
    return undefined;
  }
  // Hidden by the same ranges the picture shows its captures in.
  const rules = widths
    .map(width => `@container ${computeRecordedPictureQuery(width)}{[data-between-captures]{display:none}}`)
    .join('');
  return (
    <div className={captureColumn}>
      <style>{rules}</style>
      <div className={betweenCaptures} data-between-captures="">
        <DrawingPending />
      </div>
    </div>
  );
}

/*
 * Styles.
 */

/** The size container a recorded height reads its width from. */
const column = css({gridArea: '1 / 1', containerType: 'inline-size', pointerEvents: 'none'});

/** The size container the pending form between a picture's captures reads its width from. */
const captureColumn = css({
  display: 'grid',
  gridArea: '1 / 1',
  minWidth: 0,
  containerType: 'inline-size',
  pointerEvents: 'none'
});

const betweenCaptures = css({display: 'grid'});

const pending = css({
  gridArea: '1 / 1',
  alignSelf: 'stretch',
  justifySelf: 'stretch',
  display: 'grid',
  placeItems: 'center',
  paddingInline: 'output',
  fontSize: 'note',
  color: 'text.muted',
  pointerEvents: 'none',
  '& svg': {opacity: 'visible', animation: 'ty-spin token(durations.spin) steps(8) infinite'},
  _motionReduce: {
    '& svg': {animation: 'none', opacity: 'visible'}
  }
});

/*
 * Helpers.
 */

/** The piecewise height at the frame's integer viewport width, rounded up as the frame reports it. */
function computeSizingCss(sizing: FrameSizing, selector: string): string {
  const height = sizing.reduce((previousHeight, piece, index) => {
    const currentHeight = `(${piece.height}px + ${piece.slope} * (${FRAME_VIEWPORT_WIDTH_CSS} - ${piece.fromWidth}px))`;
    if (index === 0) {
      return currentHeight;
    }
    // Container queries can round a fractional threshold before comparing it with the column.
    const firstViewportWidth = Math.ceil(piece.fromWidth);
    const hasReachedPiece = `max(0, sign(${FRAME_VIEWPORT_WIDTH_CSS} - ${firstViewportWidth - VIEWPORT_ROUNDING_OFFSET_PX}px))`;
    // Zeroing the inactive piece avoids cancellation that rounds a flat segment up another pixel.
    return `((1 - ${hasReachedPiece}) * ${previousHeight} + ${hasReachedPiece} * ${currentHeight})`;
  }, '0px');
  return `${selector}{height:round(up, calc(${height}), 1px)}`;
}
