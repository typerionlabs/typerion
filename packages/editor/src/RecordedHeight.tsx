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

/*
 * Styles.
 */

/** The size container a recorded height reads its width from. */
const column = css({gridArea: '1 / 1', containerType: 'inline-size', pointerEvents: 'none'});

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
  return sizing
    .map((piece, index) => {
      const height = `calc(${piece.height}px + ${piece.slope} * (${FRAME_VIEWPORT_WIDTH_CSS} - ${piece.fromWidth}px))`;
      const rule = `${selector}{height:round(up, ${height}, 1px)}`;
      return index === 0
        ? rule
        : `@container (min-width: ${piece.fromWidth - VIEWPORT_ROUNDING_OFFSET_PX}px){${rule}}`;
    })
    .join('');
}
