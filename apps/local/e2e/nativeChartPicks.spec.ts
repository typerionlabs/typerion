import {expect, test} from '@playwright/test';
import type {FrameLocator, Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';

/*
 * Types.
 */

type NativeChart = {readonly name: string; readonly language: 'python' | 'r' | 'ts'; readonly source: string};

/*
 * Constants.
 */

const LOAD_MS = 240_000;
const DRAW_MS = 30_000;
const DRAG = {from: 0.62, to: 0.82};
const VALUES_R = 'data.frame(v = (0:199 * 37) %% 100, g = rep(c("a", "b"), 100))';
const MATPLOTLIB = `import matplotlib.pyplot as plt
from typerion.view import chart
`;
const HISTOGRAMS = [
  {
    name: 'matplotlib',
    language: 'python',
    source: `${MATPLOTLIB}
figure, axes = plt.subplots()
axes.hist([(i * 37) % 100 for i in range(200)], bins=10)
picked = chart(figure, pick='x', label='Picked', alt='Probe')`,
    step: 9.9,
    offset: 0
  },
  {
    name: 'ggplot',
    language: 'r',
    source: `library(ggplot2)
picked <- typerion::chart(ggplot(${VALUES_R}, aes(v)) + geom_histogram(bins = 10), pick = "x", label = "Picked", alt = "Probe")`,
    step: 11,
    offset: 5.5
  },
  {
    name: 'vega',
    language: 'ts',
    source: `import {chart} from 'typerion:view';
export const picked = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: Array.from({length: 200}, (_, i) => ({v: (i * 37) % 100}))},
  mark: 'bar', encoding: {x: {field: 'v', bin: true}, y: {aggregate: 'count'}}
}, {pick: 'x', label: 'Picked'});`,
    step: 10,
    offset: 0
  }
] as const;

const MULTIPLES: readonly NativeChart[] = [
  {
    name: 'matplotlib',
    language: 'python',
    source: `${MATPLOTLIB}
figure, axes = plt.subplots(1, 2, sharex=True, sharey=True)
for axis in axes:
    axis.plot(range(100), range(100))
picked = chart(figure, pick='x', label='Picked', alt='Probe')`
  },
  {
    name: 'ggplot',
    language: 'r',
    source: `library(ggplot2)
picked <- typerion::chart(ggplot(${VALUES_R}, aes(v, v)) + geom_point() + facet_wrap(~g), pick = "x", label = "Picked", alt = "Probe")`
  },
  {
    name: 'lattice',
    language: 'r',
    source: `picked <- typerion::chart(lattice::xyplot(v ~ v | g, ${VALUES_R}), pick = "x", label = "Picked", alt = "Probe")`
  },
  {
    name: 'vega',
    language: 'ts',
    source: `import {chart} from 'typerion:view';
export const picked = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: Array.from({length: 200}, (_, i) => ({v: (i * 37) % 100, g: i % 2 === 0 ? 'a' : 'b'}))},
  mark: 'point', encoding: {x: {field: 'v', type: 'quantitative'}, y: {field: 'v', type: 'quantitative'}, column: {field: 'g'}}
}, {pick: 'x', label: 'Picked'});`
  }
];

/*
 * Tests.
 */

test('a histogram drag takes whole native bins', async ({page}) => {
  test.setTimeout(3 * LOAD_MS);
  for (const chart of HISTOGRAMS) {
    const frame = await runChart(page, chart);
    const [low, high] = await dragAndRead(page, chart.name, frame);
    expect(checkIsEdge(low, chart.step, chart.offset), `${chart.name}: ${low}`).toBe(true);
    expect(checkIsEdge(high, chart.step, chart.offset), `${chart.name}: ${high}`).toBe(true);
  }
});

test('a drag in the second panel picks the shared axis in every panel', async ({page}) => {
  test.setTimeout(3 * LOAD_MS);
  for (const chart of MULTIPLES) {
    const frame = await runChart(page, chart);
    const [low, high] = await dragAndRead(page, chart.name, frame);
    expect(low, chart.name).toBeGreaterThan(0);
    expect(low, chart.name).toBeLessThan(45);
    expect(high, chart.name).toBeLessThan(100);
    await expect(frame.locator('[data-pick-box]'), chart.name).toHaveCount(2);
  }
});

test('zoomed Matplotlib picks use fresh axes and stay drawn through redraws', async ({page}) => {
  test.setTimeout(LOAD_MS);
  const name = 'zoom';
  const frame = await runChart(page, {
    name,
    language: 'python',
    source: `${MATPLOTLIB}
figure, axes = plt.subplots()
axes.plot(range(100), range(100))
picked = chart(figure, pick='x', label='Picked', alt='Zoom', zoom=True)`
  });
  const [low, high] = await dragAndRead(page, name, frame);
  const chart = frame.locator('[data-display]');
  const readTicks = async () => (await frame.locator('svg g[id^="xtick"] text').allTextContents()).join(' ');
  for (const key of ['+', '+']) {
    const before = await readTicks();
    await chart.focus();
    await page.keyboard.press(key);
    await expect.poll(readTicks, {timeout: DRAW_MS}).not.toBe(before);
    await expect(frame.locator('[data-pick-box]')).toHaveCount(1);
  }
  const [narrowLow, narrowHigh] = await dragAndRead(page, name, frame);
  expect(narrowHigh - narrowLow).toBeLessThan((high - low) * 0.8);
});

test('Matplotlib, base R and lattice bind keyboard range picks to native values', async ({page}) => {
  test.setTimeout(3 * LOAD_MS);
  const charts: readonly NativeChart[] = [
    {
      name: 'matplotlib',
      language: 'python',
      source: `${MATPLOTLIB}
figure, axes = plt.subplots()
axes.plot(range(100), range(100))
picked = chart(figure, pick='x', label='Picked')
ends = picked.range
__all__ = ['ends']`
    },
    {
      name: 'base',
      language: 'r',
      source: `picked <- typerion::chart(plot(0:99, 0:99, xlab = "Distance", ylab = "Height"), pick = "x", label = "Picked")
#' @export
ends <- picked$range`
    },
    {
      name: 'lattice',
      language: 'r',
      source: `picked <- typerion::chart(lattice::xyplot(0:99 ~ 0:99, xlab = "Distance", ylab = "Height"), pick = "x", label = "Picked")
#' @export
ends <- picked$range`
    }
  ];
  for (const chart of charts) {
    const frame = await runChart(page, chart);
    const group = page.getByRole('group', {name: 'Picked', exact: true});
    const minimum = group.getByRole('slider').first();
    await minimum.focus();
    await minimum.press('ArrowRight');
    const section = page.getByRole('article', {name: `Cell ${chart.name}`, exact: true});
    await expect(section.getByRole('group', {name: 'Exports'})).toContainText('[0.1, 99]', {
      timeout: DRAW_MS
    });
    await expect(frame.locator('[data-pick-box]')).toHaveCount(1);
  }
});

/*
 * Helpers.
 */

/** @sideEffect Opens and runs a native notebook through the local app. */
async function runChart(page: Page, chart: NativeChart): Promise<FrameLocator> {
  const notebook = `---\ntyperion: 1\ntitle: Native picks\n---\n\n\`\`\`${chart.language} {#${chart.name}}\n${chart.source}\n\`\`\`\n`;
  await openNotebookText(page, 'native-picks.typerion.md', notebook);
  await page.getByRole('button', {name: `Run cell ${chart.name}`, exact: true}).click();
  const frame = page.frameLocator(`iframe[title="Figure of cell ${chart.name}"]`);
  await expect(frame.locator('[data-display]')).toHaveAttribute('data-picking', '', {timeout: LOAD_MS});
  return frame;
}

/** @sideEffect Drags inside the second panel and reads the broker's announced range. */
async function dragAndRead(
  page: Page,
  name: string,
  frame: FrameLocator
): Promise<readonly [number, number]> {
  const chart = frame.locator('[data-display]');
  const status = page
    .getByRole('article', {name: `Cell ${name}`, exact: true})
    .getByRole('status')
    .filter({hasText: 'Picked'});
  const previous = await status.allTextContents();
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  if (box === null) {
    throw new Error(`The chart of cell ${name} has no box.`);
  }
  const middle = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * DRAG.from, middle);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * DRAG.to, middle + 4, {steps: 8});
  await page.mouse.up();
  if (previous.length > 0) {
    await expect(status).not.toHaveText(previous[0]!);
  }
  await expect(status).toHaveText(/Picked Picked: [-\d.]+ to [-\d.]+/);
  const match = /: ([-\d.]+) to ([-\d.]+)/.exec(await status.innerText());
  if (match === null) {
    throw new Error('The chart did not announce a numeric range.');
  }
  return [Number(match[1]), Number(match[2])];
}

function checkIsEdge(value: number, step: number, offset: number): boolean {
  const steps = (value + offset) / step;
  return Math.abs(steps - Math.round(steps)) < 0.01;
}
