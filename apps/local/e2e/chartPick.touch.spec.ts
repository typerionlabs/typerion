import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';

/*
 * Types.
 */

type Point = {readonly x: number; readonly y: number};

/*
 * Constants.
 */

const CHART_MS = 60_000;
const PICK_MS = 30_000;
const SWIPE_STEPS = 8;
const SWIPE_STEP_PX = 12;
/** How long the page must hold still before a touch counts as a tap rather than a stop. */
const STILL_MS = 150;
const NOTEBOOK = `---
typerion: 1
title: Rain
---

\`\`\`ts {#rain}
import {chart} from 'typerion:view';

const spec = {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Rain on each day',
  data: {values: [{day: 'Mon', rain: 2}, {day: 'Tue', rain: 5}, {day: 'Wed', rain: 1}]},
  mark: {type: 'point', size: 200, filled: true},
  encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}},
  height: 240
} as const;

export const rain = chart(spec, {pick: 'point', label: 'Day'});
\`\`\`

\`\`\`ts {#rainy}
import {rain} from 'cell:rain';

const picked = rain.get();
export const said = picked.isPicked ? \`Picked \${String(picked.x)}\` : 'No day picked';
\`\`\`

<!-- cell told -->
\${cell.rainy.said}.

${Array.from({length: 40}, (_, index) => `Paragraph ${index + 1}, so the page can scroll past its chart.`).join('\n\n')}
`;

/*
 * Tests.
 */

test('a tap on a mark picks it, and a swipe that starts on a mark scrolls the page and picks nothing', async ({
  page
}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openNotebookText(page, 'rain.typerion.md', NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell rainy', exact: true}).click();
  const chart = page.frameLocator('iframe[title="Figure of cell rain"]').locator('[data-display]');
  const readout = page.getByRole('article', {name: 'Cell told', exact: true}).getByRole('paragraph').first();
  await expect(chart).toHaveAttribute('tabindex', '0', {timeout: CHART_MS});
  await expect(readout).toHaveText('No day picked.', {timeout: PICK_MS});
  // Where the first day's mark is, from the ring a pick by keyboard draws, then let go of.
  await chart.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  const ring = chart.locator('[data-point-ring]');
  await expect(ring).toBeVisible();
  await expect(readout).toHaveText('Picked Mon.', {timeout: PICK_MS});
  const box = await ring.boundingBox();
  if (box === null) {
    throw new Error('The ring has no box.');
  }
  await page.keyboard.press('Escape');
  await expect(ring).toBeHidden();
  await expect(readout).toHaveText('No day picked.', {timeout: PICK_MS});
  await waitForStillPage(page);
  const mark = {x: box.x + box.width / 2, y: box.y + box.height / 2};

  const touch = await createTouch(page);
  const scrolledFrom = await page.evaluate(() => scrollY);
  await touch('touchStart', [mark]);
  for (let step = 1; step <= SWIPE_STEPS; step++) {
    await touch('touchMove', [{x: mark.x, y: mark.y - step * SWIPE_STEP_PX}]);
  }
  await touch('touchEnd', []);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scrolledFrom);
  await expect(ring).toBeHidden();
  await expect(readout).toHaveText('No day picked.');

  // A tap on the mark, where it now is, picks its day.
  await waitForStillPage(page);
  const moved = await page.evaluate(() => scrollY);
  await page.touchscreen.tap(mark.x, mark.y - (moved - scrolledFrom));
  await expect(ring).toBeVisible();
  await expect(readout).toHaveText('Picked Mon.', {timeout: PICK_MS});
  expect(errors).toEqual([]);
});

/*
 * Helpers.
 */

/** @sideEffect Sends raw touch points, which a swipe needs and Playwright's tap cannot make. */
async function createTouch(
  page: Page
): Promise<(type: 'touchStart' | 'touchMove' | 'touchEnd', points: readonly Point[]) => Promise<void>> {
  const session = await page.context().newCDPSession(page);
  return async (type, points) => {
    await session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((point, id) => ({...point, id}))
    });
  };
}

/** Waits until the page has stopped scrolling, since a touch on a page still scrolling only stops it. */
async function waitForStillPage(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const at = await page.evaluate(() => scrollY);
      await page.waitForTimeout(STILL_MS);
      return (await page.evaluate(() => scrollY)) === at;
    })
    .toBe(true);
}
