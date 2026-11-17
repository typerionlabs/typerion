import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import {chromium} from 'playwright-core';
import {expect, onTestFinished, test, vi} from 'vite-plus/test';

import {fitFrameSizing, leaveOutRunningCells, recordPage, sweepWidths} from '#/record/recordPage.ts';
import type {FrameSizing} from '#/record/recordPage.ts';

/*
 * Constants.
 */

/** Short, so a run that never ends passes its timeout at once. */
const RUN_TIMEOUT_MS = 200;

/*
 * Tests.
 */

test('a run still going at its timeout is recorded as it stands, and passes on which cells were stuck', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  // A page whose run never ends, which answers what it was asked once it is finished.
  await page.evaluate(name => {
    const asked = {leftOut: 0};
    Object.assign(window, {
      [name]: {
        ran: new Promise(() => undefined),
        leaveOutRunning: () => {
          asked.leftOut += 1;
        },
        finish: async (sizing: unknown) => ({
          manifest: {sizing, leftOut: asked.leftOut},
          assets: [],
          stuck: ['spin']
        })
      }
    });
  }, PAGE_RECORDER);

  await leaveOutRunningCells(page);
  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});

  expect(record).toEqual({manifest: {sizing: [], leftOut: 1}, assets: [], stuck: ['spin']});
});

test('a canvas that scales until its cap fits as two pieces and a hold, exact at every width', () => {
  // 12 px of padding each side, a 640 by 520 drawing, and a 480 px cap on the canvas.
  const samples = Array.from({length: 101}, (_, index) => {
    const width = 200 + index * 8;
    return {width, height: 24 + (Math.min(width - 24, 480) * 520) / 640};
  });

  const sizing = fitFrameSizing(samples);

  expect(sizing).toHaveLength(3);
  for (const sample of samples) {
    expect(readHeight(sizing, sample.width)).toBe(Math.ceil(sample.height));
  }
  expect(readHeight(sizing, 4000)).toBe(Math.ceil(samples.at(-1)!.height));
});

test('content that wraps steps at each width where a line breaks', () => {
  const samples = Array.from({length: 50}, (_, index) => {
    const width = 200 + index * 4;
    return {width, height: width < 300 ? 120 : 80};
  });

  const sizing = fitFrameSizing(samples);

  expect(readHeight(sizing, 220)).toBe(120);
  expect(readHeight(sizing, 360)).toBe(80);
});

test('a frame that steps more often than a record keeps is fitted loosely, within its limit', () => {
  const samples = Array.from({length: 201}, (_, index) => ({
    width: 200 + index * 4,
    height: 400 - Math.floor(index / 5) * 3
  }));

  const sizing = fitFrameSizing(samples);

  expect(sizing?.length).toBeLessThanOrEqual(16);
  expect(sizing?.at(-1)).toEqual({fromWidth: 1000, height: 280, slope: 0});
});

test('a step steeper than a record keeps is held to its limit, and the next piece starts after it', () => {
  const sizing = fitFrameSizing([
    {width: 200, height: 120},
    {width: 204, height: 120},
    {width: 208, height: 78},
    {width: 212, height: 78}
  ]);

  expect(sizing?.every(piece => Math.abs(piece.slope) <= 10)).toBe(true);
  expect(readHeight(sizing, 204)).toBe(120);
  expect(readHeight(sizing, 208)).toBe(78);
});

test('a sweep measures a straight frame a few dozen times, and finds a line break to within 4 px', async () => {
  const straight = vi.fn(async (width: number) => 24 + width * 0.5);
  expect(await sweepWidths(straight)).toHaveLength(51);
  expect(new Set(straight.mock.calls.map(([width]) => width)).size).toBe(straight.mock.calls.length);

  const samples = await sweepWidths(async width => (width < 430 ? 120 : 80));
  const before = samples.findLast(sample => sample.height === 120);
  const after = samples.find(sample => sample.height === 80);
  expect([before?.width, after?.width]).toEqual([428, 432]);
  expect(samples.length).toBeLessThan(70);
});

test('no samples fit nothing, and one holds its height', () => {
  expect(fitFrameSizing([])).toBeUndefined();
  expect(fitFrameSizing([{width: 320, height: 90.2}])).toEqual([{fromWidth: 320, height: 90.2, slope: 0}]);
});

/*
 * Helpers.
 */

/** A sizing's height at `width`, rounded up to a whole pixel as the page's styles round it. */
function readHeight(sizing: FrameSizing | undefined, width: number): number | undefined {
  const piece = sizing?.findLast((candidate, index) => index === 0 || candidate.fromWidth <= width);
  return piece === undefined ? undefined : Math.ceil(piece.height + piece.slope * (width - piece.fromWidth));
}
