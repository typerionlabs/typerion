import {expect, test} from '@playwright/test';
import type {Locator, Page} from '@playwright/test';

import {choosePreview, openNotebookText} from './page.fixture.ts';

/*
 * Constants.
 */

/** A native chart resolves its packages and starts its real language lane. */
const LOAD_MS = 180_000;
const DRAW_MS = 30_000;
const WHEEL_EFFECT_MS = 2_000;
const PLAIN_WHEEL_PX = 120;
const ZOOM_WHEEL_PX = -300;
const SCROLL_PARAGRAPHS = 60;
const SCROLL_TEXT = Array.from(
  {length: SCROLL_PARAGRAPHS},
  (_, index) => `Paragraph ${index + 1}, so the page can scroll past its chart.`
).join('\n\n');

const VEGA_NOTEBOOK = `---
typerion: 1
title: Chart zoom
---

\`\`\`ts {#scatter}
import {chart} from 'typerion:view';

chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{high: 0, rain: 0}, {high: 2, rain: 4}, {high: 4, rain: 2}, {high: 8, rain: 8}]},
  params: [{name: 'pan', select: 'interval', bind: 'scales'}],
  mark: 'point',
  encoding: {x: {field: 'high', type: 'quantitative'}, y: {field: 'rain', type: 'quantitative'}}
});
\`\`\`

${SCROLL_TEXT}
`;

const PLOTLY_NOTEBOOK = `---
typerion: 1
title: Native chart zoom
---

\`\`\`python {#scatter}
from typerion.view import chart
import plotly.graph_objects as go

chart(go.Figure(go.Scatter(x=[0, 2, 4, 8], y=[0, 4, 2, 8], mode='markers')), alt='Four points')
\`\`\`

${SCROLL_TEXT}

\`\`\`toml {.lock}
[pypi]
plotly = { version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3" }
\`\`\`
`;

const MATPLOTLIB_NOTEBOOK = `---
typerion: 1
title: Matplotlib zoom
---

\`\`\`python {#scatter}
from typerion.view import chart
import matplotlib.pyplot as plt

figure, axes = plt.subplots()
axes.plot(range(100), range(100))
axes.set_xlabel('Distance')
axes.set_ylabel('Height')
chart(figure, alt='A rising line', zoom=True)
\`\`\`

${SCROLL_TEXT}
`;

/*
 * Tests.
 */

test('Vega keeps plain wheel scrolling and resets Ctrl and Command zoom', async ({page}) => {
  test.setTimeout(LOAD_MS);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openNotebookText(page, 'chart-zoom.typerion.md', VEGA_NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell scatter', exact: true}).click();
  await choosePreview(page);
  const iframe = page.getByTitle('Figure of cell scatter', {exact: true});
  const frame = page.frameLocator('iframe[title="Figure of cell scatter"]');
  const svg = frame.locator('svg').first();
  await expect(svg).toBeVisible({timeout: LOAD_MS});
  const ticks = frame.locator('.role-axis-label text');
  await expect(ticks.first()).toBeVisible({timeout: DRAW_MS});
  const readTicks = async () => (await ticks.allTextContents()).toSorted().join(' ');
  const before = await readTicks();
  const section = page.getByRole('listitem', {name: 'Cell scatter', exact: true});
  const reset = section.getByRole('button', {name: 'Reset zoom', exact: true});
  await expect(reset).toBeHidden();
  await iframe.scrollIntoViewIfNeeded();
  const box = await readBox(svg);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const scrollY = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, PLAIN_WHEEL_PX);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollY);
  const hint = frame.getByRole('status').filter({hasText: 'scroll to zoom the chart'});
  await expect(hint).toHaveCSS('opacity', '1');
  expect(await readTicks()).toBe(before);
  for (const modifier of ['Control', 'Meta'] as const) {
    await modifierWheel(page, svg, modifier);
    await expect.poll(readTicks, {timeout: WHEEL_EFFECT_MS}).not.toBe(before);
    await expect(reset).toBeVisible();
    const shownHeight = (await readBox(section)).height;
    await reset.click();
    await expect.poll(readTicks, {timeout: DRAW_MS}).toBe(before);
    await expect(reset).toBeHidden();
    expect((await readBox(section)).height).toBe(shownHeight);
    await expect(frame.locator('[data-display]')).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test('native Plotly restores its drawn zoom through the shared footer', async ({page}) => {
  test.setTimeout(LOAD_MS);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openNotebookText(page, 'native-chart-zoom.typerion.md', PLOTLY_NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell scatter', exact: true}).click();
  const frame = page.frameLocator('iframe[title="Figure of cell scatter"]');
  const plot = frame.locator('.nsewdrag');
  // Preview waits for the Python lane, so it is chosen once the chart has drawn.
  await expect(plot).toBeVisible({timeout: LOAD_MS});
  await choosePreview(page);
  await expect(plot).toBeVisible({timeout: DRAW_MS});
  await expect(frame.locator('.modebar-btn[data-title^="Reset"]')).toHaveCount(0);
  const readTicks = async () => (await frame.locator('.xtick text').allTextContents()).sort();
  const before = await readTicks();
  const section = page.getByRole('listitem', {name: 'Cell scatter', exact: true});
  const reset = section.getByRole('button', {name: 'Reset zoom', exact: true});
  await expect(reset).toBeHidden();
  await modifierWheel(page, plot, 'Control');
  await expect.poll(readTicks, {timeout: WHEEL_EFFECT_MS}).not.toEqual(before);
  await expect(reset).toBeVisible();
  const shownHeight = (await readBox(section)).height;
  await reset.click();
  await expect.poll(readTicks, {timeout: DRAW_MS}).toEqual(before);
  await expect(reset).toBeHidden();
  expect((await readBox(section)).height).toBe(shownHeight);
  await expect(frame.locator('[data-display]')).toBeFocused();
  expect(errors).toEqual([]);
});

test('Matplotlib keeps plain wheel scrolling and resets its redrawn axes with chart focus', async ({
  page
}) => {
  test.setTimeout(LOAD_MS);
  const errors = new Set<string>();
  page.on('pageerror', error => errors.add(error.message));
  await openNotebookText(page, 'matplotlib-zoom.typerion.md', MATPLOTLIB_NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell scatter', exact: true}).click();
  const frame = page.frameLocator('iframe[title="Figure of cell scatter"]');
  const chart = frame.locator('[data-display]');
  await expect(chart).toHaveAttribute('data-zoom', '', {timeout: LOAD_MS});
  await choosePreview(page);
  await expect(chart).toHaveAttribute('data-zoom', '', {timeout: DRAW_MS});
  const ticks = frame.locator('svg g[id^="xtick"] text');
  await expect(ticks.first()).toBeVisible({timeout: DRAW_MS});
  const readTicks = async () => (await ticks.allTextContents()).join(' ');
  const before = await readTicks();
  const section = page.getByRole('listitem', {name: 'Cell scatter', exact: true});
  const reset = section.getByRole('button', {name: 'Reset zoom', exact: true});
  await expect(reset).toBeHidden();
  await chart.scrollIntoViewIfNeeded();
  const box = await readBox(chart);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const scrollY = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, PLAIN_WHEEL_PX);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollY);
  await expect(frame.getByRole('status').filter({hasText: 'scroll to zoom the chart'})).toHaveCSS(
    'opacity',
    '1'
  );
  expect(await readTicks()).toBe(before);
  for (const modifier of ['Control', 'Meta'] as const) {
    await chart.click();
    await modifierWheel(page, chart, modifier);
    await expect.poll(readTicks, {timeout: DRAW_MS}).not.toBe(before);
    await expect(reset).toBeVisible();
    await reset.click();
    await expect.poll(readTicks, {timeout: DRAW_MS}).toBe(before);
    await expect(reset).toBeHidden();
    await expect(chart).toBeFocused();
  }
  expect([...errors]).toEqual([]);
});

/*
 * Helpers.
 */

/** @sideEffect Reads the actual chart or section bounds, refusing a missing rendered target. */
async function readBox(target: Locator) {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error('The chart has no visible box.');
  }
  return box;
}

/** @sideEffect Sends one native modifier-wheel gesture at the current chart position. */
async function modifierWheel(page: Page, target: Locator, modifier: 'Control' | 'Meta'): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await readBox(target);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down(modifier);
  try {
    await page.mouse.wheel(0, ZOOM_WHEEL_PX);
  } finally {
    await page.keyboard.up(modifier);
  }
}
