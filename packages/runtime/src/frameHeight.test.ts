import {describe, expect, test} from 'vite-plus/test';

import {computeGrowthGuard} from '#/frameHeight.ts';
import type {GrowthGuard} from '#/frameHeight.ts';
import {MAX_FRAME_HEIGHT} from '#/schemas/limits.ts';

/*
 * Constants.
 */

const SCREEN_HEIGHT = 800;

/** One rendered frame at 60 a second, as fast as a frame sized by its content answers. */
const FRAME_MS = 16;

const FRESH: GrowthGuard = {
  height: undefined,
  step: undefined,
  streak: 0,
  reportedAt: undefined,
  ceiling: undefined
};

/*
 * Tests.
 */

describe('computeGrowthGuard', () => {
  test.each([
    [10_000_000, MAX_FRAME_HEIGHT],
    [Infinity, MAX_FRAME_HEIGHT],
    [-500, 0],
    [120.2, 121]
  ])('holds a report of %s to %s', (reported, held) => {
    expect(computeGrowthGuard(FRESH, {height: reported, at: 0}, SCREEN_HEIGHT).height).toBe(held);
  });

  test('holds a content that grows with its frame to the screen height', () => {
    // A view at 100vh with 24px of padding: each report is the frame's height plus 24, at once.
    const heights = Array.from({length: 60}, (_, index) => 300 + index * 24);

    expect(replay(heights, FRAME_MS).height).toBe(SCREEN_HEIGHT);
  });

  test('follows a view that grows at its own pace, past the screen', () => {
    // A log adding a 20px row every second.
    const heights = Array.from({length: 60}, (_, index) => 300 + index * 20);

    expect(replay(heights, 1000).height).toBe(300 + 59 * 20);
  });

  test('follows a view that grows by uneven steps, as an animation does', () => {
    expect(replay([300, 310, 335, 390, 480, 620, 810, 1000], FRAME_MS).height).toBe(1000);
  });
});

/*
 * Helpers.
 */

function replay(heights: readonly number[], gapMs: number): GrowthGuard {
  return heights.reduce(
    (guard, height, index) => computeGrowthGuard(guard, {height, at: index * gapMs}, SCREEN_HEIGHT),
    FRESH
  );
}
