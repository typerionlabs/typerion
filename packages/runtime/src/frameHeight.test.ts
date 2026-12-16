import {afterEach, describe, expect, test} from 'vite-plus/test';

import {computeGrowthGuard, listenForFrameHeight} from '#/frameHeight.ts';
import type {GrowthGuard} from '#/frameHeight.ts';
import {MAX_FRAME_HEIGHT} from '#/schemas/limits.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';

/*
 * Types.
 */

type HeightReport = {readonly height: number; readonly isPending: boolean};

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

/** A width that lands between device pixels, as a capped article's output column does. */
const FRACTIONAL_WIDTH_PX = 465.4;

/** That frame's `innerWidth` at a device pixel ratio of 2, though its `clientWidth` is 465. */
const RETINA_INNER_WIDTH = 466;

const removals: (() => void)[] = [];

/*
 * Tests.
 */

afterEach(() => {
  for (const remove of removals.splice(0)) {
    remove();
  }
});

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

describe('listenForFrameHeight', () => {
  test('takes a report from a frame whose width rounds up where its clientWidth rounds down', async () => {
    const {frame, reports} = await addListenedFrame();

    postFromFrame(frame, {width: RETINA_INNER_WIDTH, height: 245, isPending: false});

    await expect.poll(() => reports).toEqual([{height: 245, isPending: false}]);
  });

  test('drops a report measured at a width the frame no longer has', async () => {
    const {frame, reports} = await addListenedFrame();

    postFromFrame(frame, {width: 300, height: 900, isPending: false});
    postFromFrame(frame, {width: RETINA_INNER_WIDTH, height: 245, isPending: false});

    await expect.poll(() => reports).toEqual([{height: 245, isPending: false}]);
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

/** @sideEffect Adds a same-origin frame at a fractional width, listened to until the test ends. */
async function addListenedFrame(): Promise<{frame: HTMLIFrameElement; reports: HeightReport[]}> {
  const frame = document.createElement('iframe');
  frame.style.cssText = `display:block;border:0;width:${FRACTIONAL_WIDTH_PX}px`;
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, {once: true}));
  frame.srcdoc = '<!doctype html><title>frame</title>';
  document.body.append(frame);
  await loaded;
  const reports: HeightReport[] = [];
  const stop = listenForFrameHeight(frame, window.location.origin, (height, {isPending}) => {
    reports.push({height, isPending});
  });
  removals.push(() => {
    stop();
    frame.remove();
  });
  return {frame, reports};
}

/** @sideEffect Posts a trusted size report from inside the frame, as its own script would. */
function postFromFrame(
  frame: HTMLIFrameElement,
  report: {width: number; height: number; isPending: boolean}
): void {
  const document = frame.contentDocument;
  if (document === null) {
    throw new Error('The frame has no document to post from.');
  }
  const script = document.createElement('script');
  const message = {channel: RUNTIME_CHANNEL, type: 'view-size', ...report};
  script.textContent = `parent.postMessage(${JSON.stringify(message)}, '*')`;
  document.body.append(script);
}
