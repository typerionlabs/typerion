/*
 * How a slider's values sit along its track: where a value draws, which value a pointer or an arrow key
 * lands on, and how a log scale spreads orders of magnitude evenly.
 */

/*
 * Types.
 */

export type SliderScale = 'linear' | 'log';

/** What a slider's track runs over. A reversed track puts `max` at the left end. */
export type SliderTrack = {
  readonly min: number;
  readonly max: number;
  readonly step: number | undefined;
  readonly scale: SliderScale;
  readonly isReversed: boolean;
};

/*
 * Constants.
 */

/** A log slider's native input moves over this many positions, which is finer than any thumb. */
const LOG_POSITIONS = 1000;

/** A log slider without a step lands on this many significant figures: 0.05, 0.12, 1.3, 13. */
const LOG_SIGNIFICANT_FIGURES = 2;

/** The way each arrow key moves a value, as a native range input running low to high moves. */
const ARROW_DIRECTIONS: Readonly<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1
};

/** The keys that move a slider along its track, as drawn, rather than up or down its values. */
const ALONG_TRACK_KEYS: ReadonlySet<string> = new Set(['ArrowRight', 'ArrowLeft']);

/** The share of its span an arrow key moves a slider with no step, as a native slider moves one. */
const STEPLESS_SHARE = 0.01;

/** Enough figures to drop a sum's float error, so 0.3 and a step of 0.1 make 0.4. */
const STEP_SIGNIFICANT_FIGURES = 12;

/*
 * Helpers.
 */

/**
 * Throws for a track no slider can draw: an empty span, or a log scale that reaches zero, where its
 * orders of magnitude never end.
 */
export function checkTrack(label: string, track: SliderTrack): void {
  if (!(track.max > track.min)) {
    throw new Error(`The slider "${label}" needs a max above its min, not ${track.min} to ${track.max}.`);
  }
  if (track.step !== undefined && !(track.step > 0)) {
    throw new Error(`The slider "${label}" needs a step above zero, not ${track.step}.`);
  }
  if (track.scale === 'log' && track.min <= 0) {
    throw new Error(`The log slider "${label}" needs a min above zero, not ${track.min}.`);
  }
}

/** The bounds and step a native range input takes for `track`. A log track moves by positions. */
export function computeNativeRange(track: SliderTrack): {
  readonly min: number;
  readonly max: number;
  readonly step: number | 'any';
} {
  if (track.scale === 'log') {
    return {min: 0, max: LOG_POSITIONS, step: 1};
  }
  return {min: track.min, max: track.max, step: track.step ?? 'any'};
}

/** Where `value` stands on the native input: the value itself, or its log position. */
export function computeNativePosition(track: SliderTrack, value: number): number {
  if (track.scale === 'linear') {
    return value;
  }
  const ratio = Math.log(value / track.min) / Math.log(track.max / track.min);
  return Math.round(ratio * LOG_POSITIONS);
}

/** The value a native input's position stands for. */
export function computeNativeValue(track: SliderTrack, position: number): number {
  return track.scale === 'log' ? computeLogValue(track, position) : position;
}

/**
 * Where `value` sits along the track as drawn, from 0 at its left end to 1 at its right. A reversed
 * track puts `max` at the left.
 */
export function computeTrackPlace(track: SliderTrack, value: number): number {
  const fraction =
    track.scale === 'log'
      ? computeNativePosition(track, value) / LOG_POSITIONS
      : (value - track.min) / (track.max - track.min);
  const clamped = Math.min(1, Math.max(0, fraction));
  return track.isReversed ? 1 - clamped : clamped;
}

/**
 * The value under a pointer at `clientX` on a track `box` wide. A thumb's centre runs from half a thumb
 * in at each end, as a native slider's does, and the value keeps the track's step and scale.
 */
export function computePointerValue(
  track: SliderTrack,
  box: {readonly left: number; readonly width: number},
  thumbPx: number,
  clientX: number
): number {
  const along = Math.min(1, Math.max(0, (clientX - box.left - thumbPx / 2) / (box.width - thumbPx)));
  const fraction = track.isReversed ? 1 - along : along;
  if (track.scale === 'log') {
    return computeLogValue(track, Math.round(fraction * LOG_POSITIONS));
  }
  return clampToTrack(track, snapToStep(track, track.min + fraction * (track.max - track.min)));
}

/**
 * The value an arrow key moves `value` to when the slider moves itself, or `undefined` for a key the
 * native slider moves right, or no arrow at all. Left and right follow the track as drawn, so on a
 * reversed slider the right arrow lowers the value, as its thumb moves right: WebKit moves a
 * right-to-left slider against its thumb, so a reversed slider moves itself in every browser. Every
 * arrow on a log slider moves itself, since one log position can round back to the same value and leave
 * the key dead. At the end of its track, a key holds the value.
 */
export function computeKeyValue(track: SliderTrack, value: number, key: string): number | undefined {
  const direction = computeArrowDirection(track, key);
  if (direction === undefined) {
    return undefined;
  }
  if (track.scale === 'log') {
    return computeNextLogValue(track, value, direction) ?? value;
  }
  if (!track.isReversed || !ALONG_TRACK_KEYS.has(key)) {
    return undefined;
  }
  const step = track.step ?? (track.max - track.min) * STEPLESS_SHARE;
  return clampToTrack(track, dropFloatError(snapToStep(track, value + direction * step)));
}

function clampToTrack(track: SliderTrack, value: number): number {
  return Math.min(track.max, Math.max(track.min, value));
}

/**
 * The way `key` moves a value, or `undefined` for a key that doesn't. Up always raises it and down
 * lowers it, as on any slider.
 */
function computeArrowDirection(track: SliderTrack, key: string): 1 | -1 | undefined {
  const direction = ARROW_DIRECTIONS[key];
  if (direction === undefined || !track.isReversed || !ALONG_TRACK_KEYS.has(key)) {
    return direction;
  }
  return direction === 1 ? -1 : 1;
}

/** The nearest log position whose rounded value differs from `value`, or `undefined` at the track's end. */
function computeNextLogValue(track: SliderTrack, value: number, direction: 1 | -1): number | undefined {
  const start = computeNativePosition(track, value);
  for (let position = start + direction; position >= 0 && position <= LOG_POSITIONS; position += direction) {
    const next = computeLogValue(track, position);
    if (next !== value) {
      return next;
    }
  }
  return undefined;
}

/**
 * A fixed step suits only one end of a span of orders of magnitude, so without one the precision
 * follows the value.
 */
function computeLogValue(track: SliderTrack, position: number): number {
  const value = track.min * (track.max / track.min) ** (position / LOG_POSITIONS);
  if (track.step !== undefined) {
    return clampToTrack(track, dropFloatError(Math.round(value / track.step) * track.step));
  }
  return clampToTrack(track, Number(value.toPrecision(LOG_SIGNIFICANT_FIGURES)));
}

/** `value` on the nearest of the track's steps from `min`, as a native slider holds it. */
function snapToStep(track: SliderTrack, value: number): number {
  if (track.step === undefined) {
    return value;
  }
  return dropFloatError(track.min + Math.round((value - track.min) / track.step) * track.step);
}

/** A sum of steps as the step's own digits write it, so three steps of 0.1 make 0.3. */
function dropFloatError(value: number): number {
  return Number(value.toPrecision(STEP_SIGNIFICANT_FIGURES));
}
