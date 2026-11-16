/*
 * A frame's measured heights, fitted as the few straight pieces a record keeps: a frame's height
 * against its width.
 */

import type {RecordedCellSizing} from '@typerionlabs/runtime/recording';

/*
 * Types.
 */

export type FrameSizing = NonNullable<RecordedCellSizing['view']>;

export type SizeSample = {readonly width: number; readonly height: number};

/*
 * Constants.
 */

/** How far a piece may pass from a measured height, in pixels: under what a frame's rounding shows. */
const FIT_TOLERANCE = 0.25;

/** The most pieces a record keeps for one frame. A fit with more is fitted again, more loosely. */
const MAX_PIECES = 16;

const HEIGHT_DIGITS = 3;
const SLOPE_DIGITS = 5;

/*
 * Helpers.
 */

/**
 * The fewest straight pieces that pass within a quarter pixel of every measured height, then one flat
 * piece from the widest sample on, so a frame wider than any measured holds its last height. `samples`
 * are heights at increasing widths. A canvas comes out as one or two pieces. Content that wraps comes
 * out as more, with a steep piece across each width where a line breaks, and a fit past what a record
 * keeps is made again at twice the tolerance until it fits.
 */
export function fitFrameSizing(samples: readonly SizeSample[]): FrameSizing | undefined {
  const last = samples.at(-1);
  if (last === undefined) {
    return undefined;
  }
  const hold = {fromWidth: last.width, height: roundTo(last.height, HEIGHT_DIGITS), slope: 0};
  if (samples.length === 1) {
    return [hold];
  }
  // `let` because each refit doubles the tolerance the one before it used.
  let tolerance = FIT_TOLERANCE;
  let pieces = fitPieces(samples, tolerance);
  while (pieces.length >= MAX_PIECES) {
    tolerance *= 2;
    pieces = fitPieces(samples, tolerance);
  }
  return [...pieces, hold];
}

function fitPieces(samples: readonly SizeSample[], tolerance: number): FrameSizing[number][] {
  const pieces: FrameSizing[number][] = [];
  // `let` because the fit walks the samples, starting each piece where the last one ended.
  let start = 0;
  while (start < samples.length - 1) {
    let end = start + 1;
    while (end + 1 < samples.length && checkIsStraight(samples, start, end + 1, tolerance)) {
      end += 1;
    }
    const from = samples[start]!;
    const to = samples[end]!;
    pieces.push({
      fromWidth: from.width,
      height: roundTo(from.height, HEIGHT_DIGITS),
      slope: roundTo((to.height - from.height) / (to.width - from.width), SLOPE_DIGITS)
    });
    start = end;
  }
  return pieces;
}

/** Whether every sample between `start` and `end` lies within `tolerance` of the line joining them. */
function checkIsStraight(
  samples: readonly SizeSample[],
  start: number,
  end: number,
  tolerance: number
): boolean {
  const from = samples[start]!;
  const to = samples[end]!;
  const slope = (to.height - from.height) / (to.width - from.width);
  return samples
    .slice(start + 1, end)
    .every(
      sample => Math.abs(from.height + slope * (sample.width - from.width) - sample.height) <= tolerance
    );
}

function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
