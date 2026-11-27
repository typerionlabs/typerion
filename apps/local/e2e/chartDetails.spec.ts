import type {Page} from '@playwright/test';

import {openNotebookText, waitForStillPage} from './page.fixture.ts';
import {PLOTLY_LOCK} from './plotly.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const LOAD_MS = 240_000;
const DRAG_STEPS = 8;
const NODES = ['Winter', 'Spring', 'Summer', 'Autumn', 'clear', 'cloudy', 'snow', 'wet'];
const SOURCES = [0, 0, 1, 1, 2, 2, 3, 3];
const TARGETS = [4, 6, 4, 7, 4, 5, 5, 7];
const VALUES = [20, 30, 40, 10, 60, 20, 30, 40];
const CONTOUR = `import numpy as np
import matplotlib.pyplot as plt
from typerion.view import chart
x = np.linspace(1, 365, 30)
y = np.linspace(0, 30, 20)
xx, yy = np.meshgrid(x, y)
figure, axes = plt.subplots()
axes.contourf(xx, yy, np.sin(xx / 60) + yy / 10)
axes.set_xlabel('Day of the year')
axes.set_ylabel('High (°C)')
picked = chart(figure, pick='xy', label='Weather')`;
const HEATMAP = `import {chart} from 'typerion:view';
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{day: 'Mon', hour: 'Noon', high: 7}, {day: 'Tue', hour: 'Noon', high: 12}]},
  mark: {type: 'rect', stroke: 'white', strokeWidth: 2},
  encoding: {
    x: {field: 'day', type: 'ordinal', title: 'Day'},
    y: {field: 'hour', type: 'ordinal', title: 'Hour'},
    color: {field: 'high', type: 'quantitative', title: 'High (°C)'}
  }
});`;

/*
 * Tests.
 */

for (const language of ['python', 'r'] as const) {
  test(`${language} Sankey bands have visible ink and every node has its authored name`, async ({
    page
  }, testInfo) => {
    test.setTimeout(LOAD_MS * 2);
    const source =
      language === 'python'
        ? `from typerion.view import chart
import plotly.graph_objects as go
chart(go.Figure(go.Sankey(node={'label': ${JSON.stringify(NODES)}}, link={'source': ${JSON.stringify(SOURCES)}, 'target': ${JSON.stringify(TARGETS)}, 'value': ${JSON.stringify(VALUES)}})))`
        : `library(plotly)
typerion::chart(plot_ly(type = 'sankey', node = list(label = c(${NODES.map(name => JSON.stringify(name)).join(', ')})), link = list(source = c(${SOURCES.join(', ')}), target = c(${TARGETS.join(', ')}), value = c(${VALUES.join(', ')}))))`;
    await openChart(page, language, source);
    const frame = page.frameLocator('iframe[title="Figure of cell drawing"]');
    const bands = frame.locator('path.sankey-link');
    await expect(bands).toHaveCount(VALUES.length, {timeout: LOAD_MS});
    const ink = await bands.evaluateAll(paths =>
      paths.map(path => ({
        fill: getComputedStyle(path).fill,
        opacity: Number(getComputedStyle(path).fillOpacity) * Number(getComputedStyle(path).opacity),
        width: path.getBoundingClientRect().width,
        height: path.getBoundingClientRect().height
      }))
    );
    for (const band of ink) {
      expect(band.fill).not.toBe('rgb(255, 255, 255)');
      expect(band.fill).not.toBe('none');
      expect(band.opacity).toBeGreaterThan(0);
      expect(band.width).toBeGreaterThan(0);
      expect(band.height).toBeGreaterThan(0);
    }
    await expect(frame.locator('.sankey-node .node-label')).toHaveText(NODES);
    await page
      .locator('iframe[title="Figure of cell drawing"]')
      .screenshot({path: testInfo.outputPath('sankey.png')});
  });
}

test('a Matplotlib contour drag moves both axes of its range controls', async ({page}, testInfo) => {
  test.setTimeout(LOAD_MS * 2);
  await openChart(page, 'python', CONTOUR);
  const figure = page.locator('iframe[title="Figure of cell drawing"]');
  const frame = figure.contentFrame();
  const chart = frame.locator('[data-display]');
  await expect(chart).toHaveAttribute('data-picking', '', {timeout: LOAD_MS});
  const sliders = page.getByRole('article', {name: 'Cell drawing', exact: true}).getByRole('slider');
  await expect(sliders).toHaveCount(4);
  const before = await sliders.evaluateAll(elements =>
    elements.map(element => (element as HTMLInputElement).value)
  );
  await figure.scrollIntoViewIfNeeded();
  await waitForStillPage(page);
  const box = await chart.boundingBox();
  if (box === null) {
    throw new Error('The contour has no bounds.');
  }
  const from = {x: box.x + box.width * 0.4, y: box.y + box.height * 0.3};
  const to = {x: box.x + box.width * 0.6, y: box.y + box.height * 0.6};
  if (testInfo.project.use.isMobile === true) {
    const touch = await page.context().newCDPSession(page);
    const scrollBefore = await page.evaluate(() => scrollY);
    try {
      await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [from]});
      await expect(frame.locator('[data-brushing]')).toBeAttached();
      for (let step = 1; step <= DRAG_STEPS; step += 1) {
        const fraction = step / DRAG_STEPS;
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction}]
        });
      }
    } finally {
      await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
      await touch.detach();
    }
    expect(await page.evaluate(() => scrollY)).toBe(scrollBefore);
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    try {
      await page.mouse.move(to.x, to.y, {steps: DRAG_STEPS});
    } finally {
      await page.mouse.up();
    }
  }
  await expect
    .poll(() => sliders.evaluateAll(elements => elements.map(element => (element as HTMLInputElement).value)))
    .not.toEqual(before);
  const after = await sliders.evaluateAll(elements =>
    elements.map(element => Number((element as HTMLInputElement).value))
  );
  expect(after[0]).toBeGreaterThan(100);
  expect(after[1]).toBeLessThan(365);
  expect(after[2]).toBeGreaterThan(0);
  expect(after[3]).toBeLessThan(30);
  await expect(frame.locator('[data-pick-box]')).toHaveCount(1);
  await page
    .locator('iframe[title="Figure of cell drawing"]')
    .screenshot({path: testInfo.outputPath('contour-pick.png')});
});

test('heat map details swap cells without closing and hide immediately outside the frame', async ({page}) => {
  await openChart(page, 'ts', HEATMAP);
  const frame = page.frameLocator('iframe[title="Figure of cell drawing"]');
  const cells = frame.locator('.mark-rect.role-mark path');
  const tip = frame.locator('[data-hover-tip]');
  await expect(cells).toHaveCount(2, {timeout: LOAD_MS});
  await cells.first().scrollIntoViewIfNeeded();
  const first = await cells.first().boundingBox();
  const second = await cells.last().boundingBox();
  if (first === null || second === null) {
    throw new Error('The heat map has no cells.');
  }
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await expect(tip).toBeVisible();
  await expect(tip).toContainText('Mon');
  const closures = await tip.evaluateHandle(element => {
    const state = {count: 0};
    new MutationObserver(records => {
      state.count += records.filter(record => record.oldValue === null).length;
    }).observe(element, {attributes: true, attributeOldValue: true, attributeFilter: ['hidden']});
    return state;
  });
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2, {steps: 12});
  await expect(tip).toContainText('Tue');
  await expect(tip).toBeVisible();
  expect(await closures.evaluate(state => state.count)).toBe(0);
  await page.locator('[data-page-bar]').hover();
  await expect(tip).toBeHidden({timeout: 50});
  await closures.dispose();
});

for (const timezoneId of ['America/Los_Angeles', 'Pacific/Auckland']) {
  test.describe(`date-only details in ${timezoneId}`, () => {
    test.use({timezoneId});

    test('an explicit temporal tooltip keeps January 1 by pointer and keyboard', async ({page}) => {
      await openChart(
        page,
        'ts',
        `import {chart} from 'typerion:view';
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{day: '2025-01-01', high: 7.2, rain: 1.4}]},
  mark: 'point',
  encoding: {
    x: {field: 'high', type: 'quantitative'},
    y: {field: 'rain', type: 'quantitative'},
    tooltip: [{field: 'day', type: 'temporal', title: 'Day'}, {field: 'high'}, {field: 'rain'}]
  }
});`
      );
      const frame = page.frameLocator('iframe[title="Figure of cell drawing"]');
      const mark = frame.locator('.mark-symbol.role-mark path');
      const tip = frame.locator('[data-hover-tip]');
      await expect(mark).toHaveCount(1, {timeout: LOAD_MS});
      await mark.hover();
      await expect(tip).toContainText('Jan 01, 2025');
      await expect(tip).toContainText('7.2');
      await expect(tip).toContainText('1.4');
      const chart = frame.locator('[data-hover-focus]');
      await chart.focus();
      await chart.press('Home');
      await expect(tip).toContainText('Jan 01, 2025');
    });
  });
}

/*
 * Helpers.
 */

/** @sideEffect Opens a real chart producer through the app and runs its cell. */
async function openChart(page: Page, language: 'python' | 'r' | 'ts', source: string): Promise<void> {
  await openNotebookText(
    page,
    'chart-details.typerion.md',
    `---\ntyperion: 1\ntitle: Chart details\n---\n\n\`\`\`${language} {#drawing}\n${source}\n\`\`\`\n\n${PLOTLY_LOCK}`
  );
  await page.getByRole('button', {name: 'Run cell drawing', exact: true}).click();
}
