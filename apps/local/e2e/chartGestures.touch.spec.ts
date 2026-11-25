import type {Locator, Page} from '@playwright/test';

import {choosePreview, LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Point = {readonly x: number; readonly y: number};
type Touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: readonly Point[]) => Promise<void>;

/*
 * Constants.
 */

const DRAW_MS = 30_000;
const STILL_MS = 150;
const HOLD_MS = 600;
const GESTURE_STEPS = 8;
const SWIPE_STEP_PX = 12;
const PINCH_START_PX = 20;
const PINCH_STEP_PX = 8;
const TWO_FINGER_HINT = 'Use two fingers to move the chart';
const SCROLL_TEXT = Array.from(
  {length: 40},
  (_, index) => `Paragraph ${index + 1}, so the page can scroll past its chart.`
).join('\n\n');

const VEGA_CODE = `import {chart} from 'typerion:view';

chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{x: 0, y: 0}, {x: 2, y: 4}, {x: 4, y: 2}, {x: 8, y: 8}]},
  params: [{name: 'pan', select: 'interval', bind: 'scales'}],
  mark: 'point',
  encoding: {x: {field: 'x', type: 'quantitative'}, y: {field: 'y', type: 'quantitative'}},
  height: 240
});`;

const MATPLOTLIB_CODE = `from typerion.view import chart
import matplotlib.pyplot as plt

figure, axes = plt.subplots()
axes.plot(range(100), range(100))
axes.set_xlabel('Distance')
axes.set_ylabel('Height')
chart(figure, alt='A rising line', zoom=True)`;

const PLOTLY_CODE = `from typerion.view import chart
import plotly.graph_objects as go

points = [(x, y) for x in range(21) for y in range(21)]
chart(go.Figure(go.Scatter(x=[p[0] for p in points], y=[p[1] for p in points], mode='markers')), alt='A grid of points')`;

const PLOTLY_LOCK = `\n\`\`\`toml {.lock}
[pypi]
plotly = { version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3" }
\`\`\`\n`;

const PICK_NOTEBOOK = `---
typerion: 1
title: Pick a range
---

\`\`\`ts {#scatter}
import {chart} from 'typerion:view';

export const points = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: Array.from({length: 21}, (_, x) => ({x, y: x}))},
  mark: 'point',
  encoding: {x: {field: 'x', type: 'quantitative'}, y: {field: 'y', type: 'quantitative'}},
  height: 240
}, {pick: 'xy', label: 'Points'});
\`\`\`

\`\`\`ts {#reader}
import {points} from 'cell:scatter';
export const said = points.get().isPicked ? 'Picked a range' : 'No range picked';
\`\`\`

<!-- cell told -->
\${cell.reader.said}.

${SCROLL_TEXT}
`;

/*
 * Tests.
 */

test('a swipe scrolls past a pickable chart, and a held drag picks without scrolling', async ({page}) => {
  const errors = collectErrors(page);
  await openNotebookText(page, 'range.typerion.md', PICK_NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
  const chart = page.frameLocator('iframe[title="Figure of cell scatter"]').locator('svg').first();
  await expect(chart).toBeVisible({timeout: LANGUAGE_LOAD_MS});
  await choosePreview(page);
  const readout = page.getByRole('listitem', {name: 'Cell told', exact: true});
  await expect(readout).toContainText('No range picked.', {timeout: DRAW_MS});
  const touch = await createTouch(page);
  const start = await centerChart(page, chart);
  await swipe(page, touch, start);
  await expect(readout).toContainText('No range picked.');
  const at = await centerChart(page, chart);
  await heldBrush(page, touch, at);
  await expect(readout).toContainText('Picked a range.', {timeout: DRAW_MS});
  expect([...errors]).toEqual([]);
});

for (const {name, language, code, ticks} of [
  {name: 'Vega-Lite', language: 'ts', code: VEGA_CODE, ticks: '.role-axis-label text'},
  {name: 'Matplotlib', language: 'python', code: MATPLOTLIB_CODE, ticks: 'svg g[id^="xtick"] text'}
]) {
  test(`${name}: one finger scrolls with a hint, two fingers zoom, and Reset zoom restores the chart`, async ({
    page
  }) => {
    test.setTimeout(LANGUAGE_LOAD_MS);
    const errors = collectErrors(page);
    await openNotebookText(page, 'zoom.typerion.md', createNotebook(language, code));
    await page.getByRole('button', {name: 'Run cell scatter', exact: true}).click();
    const frame = page.frameLocator('iframe[title="Figure of cell scatter"]');
    const chart = frame.locator('[data-display]');
    await expect(frame.locator(ticks).first()).toBeVisible({timeout: LANGUAGE_LOAD_MS});
    await choosePreview(page);
    await expect(frame.locator(ticks).first()).toBeVisible({timeout: DRAW_MS});
    const readTicks = async () => (await frame.locator(ticks).allTextContents()).toSorted().join(' ');
    const before = await readTicks();
    const touch = await createTouch(page);
    const start = await centerChart(page, chart);
    await swipe(page, touch, start);
    await expect(frame.getByRole('status').filter({hasText: TWO_FINGER_HINT})).toHaveCSS('opacity', '1');
    expect(await readTicks()).toBe(before);
    const at = await centerChart(page, chart);
    await pinch(page, touch, at);
    await expect.poll(readTicks, {timeout: DRAW_MS}).not.toBe(before);
    const reset = page
      .getByRole('listitem', {name: 'Cell scatter', exact: true})
      .getByRole('button', {name: 'Reset zoom', exact: true});
    await expect(reset).toBeVisible();
    await reset.tap();
    await expect.poll(readTicks, {timeout: DRAW_MS}).toBe(before);
    await expect(reset).toBeHidden();
    expect([...errors]).toEqual([]);
  });
}

test('Plotly: one finger scrolls with a hint, two fingers zoom, and a held drag brushes', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  const errors = collectErrors(page);
  await openNotebookText(page, 'points.typerion.md', createNotebook('python', PLOTLY_CODE, PLOTLY_LOCK));
  await page.getByRole('button', {name: 'Run cell scatter', exact: true}).click();
  const frame = page.frameLocator('iframe[title="Figure of cell scatter"]');
  const chart = frame.locator('.nsewdrag');
  await expect(chart).toBeVisible({timeout: LANGUAGE_LOAD_MS});
  await choosePreview(page);
  await expect(chart).toBeVisible({timeout: DRAW_MS});
  const readPlot = () =>
    frame.locator('.js-plotly-plot').evaluate(element => {
      const plot = element as HTMLElement & {
        readonly _fullLayout: {
          readonly dragmode: unknown;
          readonly xaxis: {readonly range: readonly number[]};
        };
        readonly data: readonly {readonly selectedpoints?: readonly number[]}[];
      };
      const [low, high] = plot._fullLayout.xaxis.range;
      return {
        width: high - low,
        dragmode: plot._fullLayout.dragmode,
        picked: plot.data[0].selectedpoints?.length ?? 0
      };
    });
  const {width} = await readPlot();
  const touch = await createTouch(page);
  const start = await centerChart(page, chart);
  await swipe(page, touch, start);
  await expect(frame.getByRole('status').filter({hasText: TWO_FINGER_HINT})).toHaveCSS('opacity', '1');
  expect((await readPlot()).width).toBe(width);
  await expectNoFrameScroll(frame.locator('html'));
  const zoomAt = await centerChart(page, chart);
  await pinch(page, touch, zoomAt);
  await expect.poll(async () => (await readPlot()).width).toBeLessThan(width / 2);
  const brushAt = await centerChart(page, chart);
  await heldBrush(page, touch, brushAt);
  await expect.poll(async () => (await readPlot()).picked).toBeGreaterThan(0);
  expect((await readPlot()).dragmode).toBe(false);
  await expectNoFrameScroll(frame.locator('html'));
  expect([...errors]).toEqual([]);
});

/*
 * Helpers.
 */

function createNotebook(language: string, code: string, lock = ''): string {
  return `---\ntyperion: 1\ntitle: Chart gestures\n---\n\n\`\`\`${language} {#scatter}\n${code}\n\`\`\`\n\n${SCROLL_TEXT}\n${lock}`;
}

/** @sideEffect Collects browser errors during the notebook flow. */
function collectErrors(page: Page): Set<string> {
  const errors = new Set<string>();
  page.on('pageerror', error => errors.add(error.message));
  return errors;
}

/** @sideEffect Sends raw touch points through Chromium, including multi-finger gestures. */
async function createTouch(page: Page): Promise<Touch> {
  const session = await page.context().newCDPSession(page);
  return async (type, points) => {
    await session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((point, id) => ({...point, id}))
    });
  };
}

/** @sideEffect Centers the drawn chart after any momentum scroll has settled. */
async function centerChart(page: Page, chart: Locator): Promise<Point> {
  await waitForStillPage(page);
  await chart.evaluate(element => element.scrollIntoView({block: 'center'}));
  await waitForStillPage(page);
  const box = await chart.boundingBox();
  if (box === null) {
    throw new Error('The chart has no visible box.');
  }
  return {x: box.x + box.width / 2, y: box.y + box.height / 2};
}

/** @sideEffect Swipes across the chart and observes native page scrolling. */
async function swipe(page: Page, touch: Touch, at: Point): Promise<void> {
  const before = await page.evaluate(() => scrollY);
  await touch('touchStart', [at]);
  for (let step = 1; step <= GESTURE_STEPS; step++) {
    await touch('touchMove', [{x: at.x, y: at.y - step * SWIPE_STEP_PX}]);
  }
  await touch('touchEnd', []);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
}

/** @sideEffect Spreads two fingers and verifies that the page does not move. */
async function pinch(page: Page, touch: Touch, at: Point): Promise<void> {
  const before = await page.evaluate(() => scrollY);
  await touch('touchStart', [
    {x: at.x - PINCH_START_PX, y: at.y},
    {x: at.x + PINCH_START_PX, y: at.y}
  ]);
  for (let step = 1; step <= GESTURE_STEPS; step++) {
    const spread = PINCH_START_PX + step * PINCH_STEP_PX;
    await touch('touchMove', [
      {x: at.x - spread, y: at.y},
      {x: at.x + spread, y: at.y}
    ]);
  }
  await touch('touchEnd', []);
  expect(await page.evaluate(() => scrollY)).toBe(before);
}

/** @sideEffect Holds then drags a box while the page stays still. */
async function heldBrush(page: Page, touch: Touch, at: Point): Promise<void> {
  const before = await page.evaluate(() => scrollY);
  await touch('touchStart', [{x: at.x - 60, y: at.y - 40}]);
  await page.waitForTimeout(HOLD_MS);
  for (let step = 1; step <= GESTURE_STEPS; step++) {
    await touch('touchMove', [{x: at.x - 60 + step * 15, y: at.y - 40 + step * 10}]);
  }
  await touch('touchEnd', []);
  expect(await page.evaluate(() => scrollY)).toBe(before);
}

/** @sideEffect Waits until a fresh touch will not merely stop a momentum scroll. */
async function waitForStillPage(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const at = await page.evaluate(() => scrollY);
      await page.waitForTimeout(STILL_MS);
      return (await page.evaluate(() => scrollY)) === at;
    })
    .toBe(true);
}

async function expectNoFrameScroll(html: Locator): Promise<void> {
  expect(await html.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
}
