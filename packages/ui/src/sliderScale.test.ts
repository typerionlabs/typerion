import {describe, expect, test} from 'vitest';

import {
  checkTrack,
  computeKeyValue,
  computeNativePosition,
  computeNativeValue,
  computePointerValue,
  computeTrackPlace
} from '#/sliderScale.ts';
import type {SliderTrack} from '#/sliderScale.ts';

/*
 * Constants.
 */

const EVEN: SliderTrack = {min: 0, max: 1, step: 0.1, scale: 'linear', isReversed: false};

const REVERSED: SliderTrack = {...EVEN, isReversed: true};

/** Four orders of magnitude, so each spans a quarter of the track. */
const LOG: SliderTrack = {min: 0.01, max: 100, step: undefined, scale: 'log', isReversed: false};

/** A track 120px wide from 10px in, with a 20px thumb whose centre runs from 20px to 120px. */
const BOX = {left: 10, width: 120};

const THUMB_PX = 20;

/*
 * Tests.
 */

describe('computeTrackPlace', () => {
  test('places a value from the left on a track that runs low to high, and from the right on a reversed one', () => {
    expect(computeTrackPlace(EVEN, 0.25)).toBe(0.25);
    expect(computeTrackPlace(REVERSED, 0.25)).toBe(0.75);
    expect(computeTrackPlace(REVERSED, 0)).toBe(1);
  });

  test('spreads each order of magnitude evenly on a log track', () => {
    expect(computeTrackPlace(LOG, 1)).toBe(0.5);
    expect(computeTrackPlace(LOG, 0.1)).toBe(0.25);
  });
});

describe('computeKeyValue', () => {
  test('moves a reversed track against its values with the right arrow, one step, held at the ends', () => {
    expect(computeKeyValue(REVERSED, 0.3, 'ArrowRight')).toBe(0.2);
    expect(computeKeyValue(REVERSED, 0.3, 'ArrowLeft')).toBe(0.4);
    expect(computeKeyValue(REVERSED, 1, 'ArrowLeft')).toBe(1);
    expect(computeKeyValue({...REVERSED, step: undefined, max: 200}, 50, 'ArrowLeft')).toBe(52);
  });

  test('moves every arrow itself, up and down by value, and leaves other keys to the native slider', () => {
    expect(computeKeyValue(EVEN, 0.3, 'ArrowRight')).toBe(0.4);
    expect(computeKeyValue(EVEN, 0.3, 'ArrowDown')).toBe(0.2);
    expect(computeKeyValue(REVERSED, 0.3, 'ArrowUp')).toBe(0.4);
    expect(computeKeyValue(REVERSED, 0.3, 'Home')).toBeUndefined();
  });

  test('moves a log track to the next value that differs, so no key is dead', () => {
    const next = computeKeyValue(LOG, 1, 'ArrowRight') ?? 0;

    expect(next).toBeGreaterThan(1);
    expect(computeKeyValue(LOG, next, 'ArrowLeft')).toBe(1);
    expect(computeKeyValue(LOG, 100, 'ArrowUp')).toBe(100);
  });
});

describe('computePointerValue', () => {
  test("reads a thumb's centre from half a thumb in at each end, on its step", () => {
    expect(computePointerValue(EVEN, BOX, THUMB_PX, 20)).toBe(0);
    expect(computePointerValue(EVEN, BOX, THUMB_PX, 72)).toBe(0.5);
    expect(computePointerValue(EVEN, BOX, THUMB_PX, 500)).toBe(1);
  });

  test('lands on the step itself, with no float error from adding steps up', () => {
    expect(computePointerValue(EVEN, BOX, THUMB_PX, 50)).toBe(0.3);
    const logStepped: SliderTrack = {...LOG, step: 0.1};
    expect(computePointerValue(logStepped, BOX, THUMB_PX, 57)).toBe(0.3);
  });

  test('reads a reversed track from its right end', () => {
    expect(computePointerValue(REVERSED, BOX, THUMB_PX, 20)).toBe(1);
  });
});

describe('the native position of a log track', () => {
  test('reads back as the value it came from, to two figures', () => {
    expect(computeNativeValue(LOG, computeNativePosition(LOG, 0.5))).toBe(0.5);
  });
});

describe('checkTrack', () => {
  test('refuses a step that never moves the slider', () => {
    expect(() => checkTrack('Mass', {...EVEN, step: 0})).toThrow(
      'The slider "Mass" needs a step above zero, not 0.'
    );
    expect(() => checkTrack('Mass', {...EVEN, step: Number.NaN})).toThrow(
      'The slider "Mass" needs a step above zero, not NaN.'
    );
  });

  test('refuses a log track that reaches zero, and a track with no span', () => {
    expect(() => checkTrack('Mass', {...LOG, min: 0})).toThrow(
      'The log slider "Mass" needs a min above zero, not 0.'
    );
    expect(() => checkTrack('Mass', {...EVEN, max: 0})).toThrow(
      'The slider "Mass" needs a max above its min, not 0 to 0.'
    );
  });
});
