import {fileURLToPath} from 'node:url';

import type {FrameLocator, Page} from '@playwright/test';

import {gotoHydrated, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Observable Plot through `chart`, as every other library: its marks' details under a mouse and the
 * keyboard, the page's colors where its author chose none, a pick along its own scales, and a pick of
 * its marks, each read in another cell.
 */

/*
 * Constants.
 */

const EDIT_PATH = /\/drafts\/[a-z2-7]+\/edit$/;

const PLOT_RESPONSES = fileURLToPath(new URL('./plotResponses.fixture.har.zip', import.meta.url));

const EXTERNAL_REQUEST = /^https?:\/\/(?!(?:127\.0\.0\.1|(?:[^/]+\.)?localhost)(?::\d+)?\/)/;

/** The first chart also starts the runtime and checker. */
const CHART_LOAD_MS = 120_000;

const RERUN_MS = 60_000;

/** The low end of the page's sequential scale, viridis, which replaces Plot's own turbo. */
const SEQUENTIAL_LOW = 'rgb(68, 1, 84)';

/**
 * Three marks inside the plot, and two at its corners, so a box drawn around the first three leaves the
 * others out.
 */
const HIGHS =
  '[{high: 2, rain: 1}, {high: 3, rain: 2}, {high: 4, rain: 1}, {high: 9, rain: 8}, {high: 0, rain: 0}]';

const NOTEBOOK_TEXT = `---
typerion: 1
title: Plot figures
---

\`\`\`ts {#dots}
import * as Plot from '@observablehq/plot';
import {chart} from 'typerion:view';

export const picked = chart(
  Plot.plot({x: {label: 'High'}, y: {label: 'Rain'}, marks: [Plot.dot(${HIGHS}, {x: 'high', y: 'rain', fill: 'rain'})]}),
  {pick: 'xy', label: 'Days'}
);
\`\`\`

\`\`\`ts {#reader}
import {picked} from 'cell:dots';
import {table} from 'typerion:view';

table([{counted: ${HIGHS}.filter(({high, rain}) => picked.get().contains(high, rain)).length}]);
\`\`\`

\`\`\`ts {#kinds}
import * as Plot from '@observablehq/plot';
import {chart} from 'typerion:view';

const kinds = [{kind: 'clear', days: 25}, {kind: 'wet', days: 165}];
export const kindsPicked = chart(
  Plot.plot({marks: [Plot.barY(kinds, {x: 'kind', y: 'days', title: ({kind, days}) => \`Kind: \${kind}\\nDays: \${days}\`})]}),
  {pick: 'points', label: 'Kinds'}
);
\`\`\`

\`\`\`ts {#kinds-reader}
import {kindsPicked} from 'cell:kinds';
import {table} from 'typerion:view';

table([{picked: kindsPicked.get().rows.map(row => row.Kind).join(' ') || 'none'}]);
\`\`\`

\`\`\`ts {#contours}
import * as Plot from '@observablehq/plot';
import {chart} from 'typerion:view';

const grid = Array.from({length: 25}, (_, at) => {
  const x = at % 5;
  const y = Math.floor(at / 5);
  return {x, y, density: 10 - (x - 2) ** 2 - (y - 2) ** 2};
});
chart(Plot.plot({
  color: {label: 'Density', legend: true},
  marks: [Plot.contour(grid, {x: 'x', y: 'y', fill: 'density', thresholds: [4, 6, 8], interpolate: 'barycentric'})]
}));
\`\`\`

\`\`\`toml {.lock}
[npm]
"@observablehq/plot" = "0.6.17"
\`\`\`
`;

const DATA_NOTEBOOK_TEXT = `---
typerion: 1
title: Planet moons
---

\`\`\`csv {#planets key=name types="moons:number"}
name,moons
Saturn,293
\`\`\`

\`\`\`ts {#moons}
import * as Plot from '@observablehq/plot';
import {rows} from 'cell:planets';
import {chart} from 'typerion:view';

chart(Plot.plot({marks: [Plot.barY(rows, {x: 'name', y: 'moons'}), Plot.text(rows, {x: 'name', y: 'moons', text: 'moons'})]}));
\`\`\`

\`\`\`ts {#lookup}
import {byKey} from 'cell:planets';
import {table} from 'typerion:view';

table([{saturnMoons: byKey.Saturn.moons}]);
\`\`\`

\`\`\`toml {.lock}
[npm]
"@observablehq/plot" = "0.6.17"
\`\`\`
`;

/*
 * Tests.
 */

test("a Plot figure shows its marks' details in the page's colors, and picks along its scales and of its marks", async ({
  page,
  isMobile
}) => {
  test.setTimeout(2 * CHART_LOAD_MS + 4 * RERUN_MS);
  const externalFailures = await replayPlot(page);
  await openNotebook(page);

  // Plot's own scheme for numbers gives way to the page's, at the same places along it.
  const dots = figureOf(page, 'dots');
  await expect(dots.locator('[data-pick-layer]')).toBeAttached({timeout: CHART_LOAD_MS});
  const fills = await dots
    .locator('g[aria-label="dot"] circle')
    .evaluateAll(circles => circles.map(circle => circle.getAttribute('fill')));
  expect(fills).toContain(SEQUENTIAL_LOW);

  const firstDot = dots.locator('g[aria-label="dot"] circle').first();
  if (isMobile) {
    await firstDot.tap();
  } else {
    await firstDot.hover();
  }
  await expect(dots.locator('[data-hover-tip]')).toHaveText(/^High: 2\nRain: 1\b/);

  // The keyboard steps to the leftmost mark and says it, as every chart's hover does.
  await dots.locator('[data-display]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(dots.locator('[data-hover-said]')).toHaveText(/^High: 0, Rain: 0\b.*\. 1 of 5\.$/);

  // A drag around the three low marks picks them, and the reading cell counts them.
  await runCell(page, 'reader');
  const counted = page.getByRole('table').filter({hasText: 'counted'});
  await expect(counted.getByRole('cell')).toHaveText(['5'], {timeout: RERUN_MS});
  await dragAround(page, dots, 3);
  await expect(counted.getByRole('cell')).toHaveText(['3'], {timeout: RERUN_MS});

  // A click on a bar picks its mark, and the reading cell gets the bar's row, as its title names it.
  await runCell(page, 'kinds');
  const kinds = figureOf(page, 'kinds');
  await expect(kinds.locator('[data-point-picking]')).toBeAttached({timeout: RERUN_MS});
  await runCell(page, 'kinds-reader');
  const picks = page.getByRole('table').filter({hasText: 'picked'});
  await expect(picks.getByRole('cell')).toHaveText(['none'], {timeout: RERUN_MS});
  // The pointer comes to rest on the bar first, for the same reason a drag hovers before it presses.
  const bar = kinds.locator('g[aria-label="bar"] rect').nth(1);
  await bar.hover();
  await bar.click();
  await expect(picks.getByRole('cell')).toHaveText(['wet'], {timeout: RERUN_MS});

  await runCell(page, 'contours');
  const contours = figureOf(page, 'contours');
  await expect(contours.locator('g[aria-label="contour"] path').first()).toBeVisible({timeout: RERUN_MS});
  await contours.locator('[data-display]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(contours.locator('[data-hover-said]')).toHaveText(/^Density: (4|6|8)\. [123] of 3\.$/);
  expect([...externalFailures]).toEqual([]);
});

test('a data edit updates the chart and reader without Run', async ({page}) => {
  test.setTimeout(CHART_LOAD_MS + 2 * RERUN_MS);
  const externalFailures = await replayPlot(page);
  await openNotebookText(page, 'planet-moons.typerion.md', DATA_NOTEBOOK_TEXT);
  await runCell(page, 'moons');
  const labels = figureOf(page, 'moons').locator('g[aria-label="text"] text');
  await expect(labels).toContainText(['293'], {timeout: CHART_LOAD_MS});
  await runCell(page, 'lookup');
  const lookup = page.getByRole('table').filter({hasText: 'saturnMoons'});
  await expect(lookup.getByRole('cell')).toHaveText(['293'], {timeout: RERUN_MS});
  await expect(page.getByRole('button', {name: 'Run cell planets', exact: true})).toHaveCount(0);

  const grid = page.getByRole('grid', {name: 'Data of cell planets'});
  await grid.locator('[data-row="0"][data-column="1"]').dblclick();
  await page.getByRole('textbox', {name: 'Value', exact: true}).fill('250');
  await page.keyboard.press('Enter');

  await expect(labels).toContainText(['250'], {timeout: RERUN_MS});
  await expect(labels).not.toContainText(['293']);
  await expect(lookup.getByRole('cell')).toHaveText(['250'], {timeout: RERUN_MS});
  expect([...externalFailures]).toEqual([]);
});

/*
 * Helpers.
 */

/** @sideEffect Replays pinned library responses and blocks every uncaptured external request. */
async function replayPlot(page: Page): Promise<ReadonlySet<string>> {
  const failures = new Set<string>();
  await page.context().route(EXTERNAL_REQUEST, async route => {
    failures.add(route.request().url());
    await route.abort('blockedbyclient');
  });
  await page.context().routeFromHAR(PLOT_RESPONSES, {url: EXTERNAL_REQUEST, notFound: 'fallback'});
  return failures;
}

/** @sideEffect Opens the notebook as a draft and runs its first chart. */
async function openNotebook(page: Page): Promise<void> {
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({name: 'plot.typerion.md', mimeType: 'text/markdown', buffer: Buffer.from(NOTEBOOK_TEXT)});
  await expect(page).toHaveURL(EDIT_PATH);
  await runCell(page, 'dots');
}

/** @sideEffect Runs the cell. */
async function runCell(page: Page, name: string): Promise<void> {
  await page.getByRole('button', {name: `Run cell ${name}`, exact: true}).click();
}

function figureOf(page: Page, name: string): FrameLocator {
  return page.frameLocator(`iframe[title="Figure of cell ${name}"]`);
}

/**
 * Drags a box just around a figure's first `count` dots, from where they're drawn.
 * @sideEffect Picks on the chart.
 */
async function dragAround(page: Page, figure: FrameLocator, count: number): Promise<void> {
  const display = figure.locator('[data-display]');
  const marks = await figure.locator('g[aria-label="dot"] circle').evaluateAll((circles, taken) => {
    const corner = circles[0]?.closest('[data-display]')?.getBoundingClientRect();
    return circles.slice(0, taken).map(circle => {
      const box = circle.getBoundingClientRect();
      return {
        left: box.left - (corner?.left ?? 0),
        top: box.top - (corner?.top ?? 0),
        right: box.right - (corner?.left ?? 0),
        bottom: box.bottom - (corner?.top ?? 0)
      };
    });
  }, count);
  if (marks.length < count) {
    throw new Error('The dots have no marks to drag around.');
  }
  const left = Math.min(...marks.map(mark => mark.left));
  const top = Math.min(...marks.map(mark => mark.top));
  const right = Math.max(...marks.map(mark => mark.right));
  const bottom = Math.max(...marks.map(mark => mark.bottom));
  // A hover finds the chart where it has come to rest. A press at page coordinates read just after a
  // scroll can land on the frame's element in the page, which the chart never hears.
  await display.hover({position: {x: left - 6, y: top - 6}});
  await page.mouse.down();
  await display.hover({position: {x: right + 6, y: bottom + 6}});
  await page.mouse.up();
}
