import type {CDPSession, Locator, Page} from '@playwright/test';

import {
  choosePreview,
  gotoHydrated,
  LANGUAGE_LOAD_MS,
  openNotebookText,
  waitForStillPage
} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Point = {readonly x: number; readonly y: number};

/*
 * Constants.
 */

const GESTURE_STEPS = 8;
const SWIPE_PX = 120;
const VERTICAL_DRIFT_PX = 4;
const START_AMOUNT = '40';

const SCROLL_NOTEBOOK = `---
typerion: 1
title: Scroll past controls
---

\`\`\`ts {#controls}
import {number, slider} from 'typerion:input';
import {table} from 'typerion:view';
export const span = slider({label: 'Span', min: 0, max: 100, value: [20, 60], step: 1});
export const count = number({label: 'Count', value: 3, min: 0, max: 10, step: 1});
table([Object.fromEntries(Array.from({length: 8}, (_, index) => [
  'Column ' + index, 'A long table value in column ' + index
]))]);
\`\`\`

<!-- cell after -->
${'Keep reading below the controls and the wide table.\n\n'.repeat(40)}
`;

/*
 * Tests.
 */

test('a published Python slider scrolls vertically, drags horizontally, and accepts track taps', async ({
  page
}) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  await gotoHydrated(page, '/examples/python-imports');
  const slider = page.getByRole('slider', {name: 'amount', exact: true});
  const typed = page.getByRole('textbox', {name: 'amount, typed', exact: true});
  await expect(slider).toHaveValue(START_AMOUNT);
  expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  const touch = await page.context().newCDPSession(page);

  for (const along of [0.4, 0.9]) {
    const start = await centerControl(page, slider, along);
    const before = await page.evaluate(() => scrollY);
    await gesture(page, touch, start, {x: start.x + VERTICAL_DRIFT_PX, y: start.y - SWIPE_PX});
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
    await expect(slider).toHaveValue(START_AMOUNT);
    await expect(typed).toHaveValue(START_AMOUNT);
  }

  const start = await centerControl(page, slider, 0.4);
  const end = await pointAlong(slider, 0.7);
  await gesture(page, touch, start, end);
  const dragged = await slider.inputValue();
  expect(Number(dragged)).toBeGreaterThan(Number(START_AMOUNT));
  await expect(typed).toHaveValue(dragged);
  const gauge = page.frameLocator('iframe[title="Figure of cell gauge"]').getByRole('img');
  await expect(gauge).toHaveAttribute('aria-label', `A gauge at ${dragged}%`, {timeout: LANGUAGE_LOAD_MS});

  const tap = await centerControl(page, slider, 0.9);
  await gesture(page, touch, tap, tap);
  const tapped = await slider.inputValue();
  expect(Number(tapped)).toBeGreaterThan(Number(dragged));
  await expect(typed).toHaveValue(tapped);
  await expect(gauge).toHaveAttribute('aria-label', `A gauge at ${tapped}%`, {timeout: LANGUAGE_LOAD_MS});
});

test('range thumbs, numeric fields, and sideways tables leave vertical gestures to the page', async ({
  page
}) => {
  await openNotebookText(page, 'scroll.typerion.md', SCROLL_NOTEBOOK);
  const low = page.getByRole('slider', {name: 'Span, low', exact: true});
  const high = page.getByRole('slider', {name: 'Span, high', exact: true});
  await expect(low).toHaveValue('20');
  await choosePreview(page);
  const touch = await page.context().newCDPSession(page);
  const track = page.getByRole('group', {name: 'Span', exact: true});
  const count = page.getByRole('textbox', {name: 'Count, typed', exact: true});
  const table = page.locator('div[aria-busy]').filter({has: page.locator('table')});
  for (const [control, along] of [
    [track, 0.2],
    [track, 0.6],
    [count, 0.5],
    [table, 0.5]
  ] as const) {
    const start = await centerControl(page, control, along);
    const before = await page.evaluate(() => scrollY);
    await gesture(page, touch, start, {x: start.x + VERTICAL_DRIFT_PX, y: start.y - SWIPE_PX});
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
    await expect(low).toHaveValue('20');
    await expect(high).toHaveValue('60');
    await expect(count).toHaveValue('3');
  }
  const start = await centerControl(page, table, 0.8);
  const end = await pointAlong(table, 0.2);
  const before = await page.evaluate(() => scrollY);
  await gesture(page, touch, start, end);
  await expect.poll(() => table.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

/*
 * Helpers.
 */

/** @sideEffect Centers a control after native momentum scrolling has stopped. */
async function centerControl(page: Page, control: Locator, along: number): Promise<Point> {
  await waitForStillPage(page);
  await control.evaluate(element => element.scrollIntoView({block: 'center'}));
  await waitForStillPage(page);
  return pointAlong(control, along);
}

async function pointAlong(control: Locator, along: number): Promise<Point> {
  const box = await control.boundingBox();
  if (box === null) {
    throw new Error('The control has no visible box.');
  }
  return {x: box.x + box.width * along, y: box.y + box.height / 2};
}

/** @sideEffect Sends a paced native touch gesture, including a stationary tap. */
async function gesture(page: Page, touch: CDPSession, from: Point, to: Point): Promise<void> {
  await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [from]});
  for (let step = 1; step <= GESTURE_STEPS; step++) {
    await page.evaluate(() => {
      const frame = Promise.withResolvers<number>();
      requestAnimationFrame(frame.resolve);
      return frame.promise;
    });
    const fraction = step / GESTURE_STEPS;
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction}]
    });
  }
  await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}
