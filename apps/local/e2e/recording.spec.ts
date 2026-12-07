/*
 * A recorder drives a library page as a host's recorder would: the page runs every cell, and the record
 * that comes back holds each cell's first result and each frame's height at any width.
 */

import {readFile} from 'node:fs/promises';

import {chromium} from '@playwright/test';
import type {BrowserContext, Page} from '@playwright/test';
import {cacheTestAssets, reportTestAssets} from '@typerionlabs/config/testAssets';
import {preparePageRecording, recordPage} from '@typerionlabs/run/record';
import type {RecordedPage} from '@typerionlabs/runtime/page-recorder';

import {BASE_URL, E2E_PORT} from '../playwright.config.ts';
import type {RecordingWindow} from './recording.fixture.tsx';
import {expect, test as base} from './test.fixture.ts';

/*
 * Types.
 */

type Sizing = readonly {readonly fromWidth: number; readonly height: number; readonly slope: number}[];

/*
 * Constants.
 */

/** The stars' cells run in TypeScript alone, so the time is its three views' sweeps. */
const RUN_MS = 60_000;
const RECORD_MS = 240_000;

/** Data cells' TypeScript, Python and R cells each run small, so its time is its one figure's sweep. */
const VALUES_RUN_MS = 30_000;
const VALUES_RECORD_MS = 30_000;

/** A frame rounds its height up to a whole pixel, and a fit passes within a quarter pixel. */
const HEIGHT_SLACK_PX = 1;

const DISPLAY_PAGE = /\/display\.html(?:\?|$)/;

const RECORDING_DOCUMENT = [
  '<!doctype html><html lang="en"><head><meta charset="utf-8">',
  '<link rel="stylesheet" href="/src/index.css">',
  '<script type="module">',
  "import RefreshRuntime from '/@react-refresh';",
  'RefreshRuntime.injectIntoGlobalHook(window);',
  'window.$RefreshReg$ = () => {};',
  'window.$RefreshSig$ = () => type => type;',
  'window.__vite_plugin_react_preamble_installed__ = true;',
  '</script>',
  '<script type="module" src="/e2e/recording.fixture.tsx"></script>',
  '</head><body><div id="reader"></div></body></html>'
].join('');

const SQL_NOTEBOOK = `---
typerion: 1
title: Planets by year
---

\`\`\`csv {#archive types=disc_year:number read=""}
disc_year
2006
2014
2014
\`\`\`

\`\`\`python {#catalog read="output"}
from cell.archive import rows as planets
from typerion.input import slider
since = slider(label='Since', min=1990, max=2025, value=2005, step=1)
total = len(planets)
__all__ = ['planets', 'since', 'total']
\`\`\`

\`\`\`sql {#by-year columns="year:number found:number" read=""}
select disc_year as year, count(*) as found
from cell.catalog.planets
where disc_year > $cell.catalog.since
group by all order by year
\`\`\`

\`\`\`ts {#chart read="output"}
import {chart} from 'typerion:view';
import {since, total} from 'cell:catalog';
import {rows} from 'cell:by-year';
export const found = rows.reduce((sum, row) => sum + row.found, 0);
export const percent = (100 * found / total).toFixed(1);
chart({$schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  title: \`Planets found since \${since}\`,
  data: {values: rows}, mark: 'bar', width: 640, height: 180,
  encoding: {x: {field: 'year', type: 'ordinal'},
    y: {field: 'found', type: 'quantitative'}}});
\`\`\`
`;

const SQL_VARIANTS = {
  saved: SQL_NOTEBOOK,
  schemaFree: SQL_NOTEBOOK.replace("$schema: 'https://vega.github.io/schema/vega-lite/v6.json',", ''),
  random: SQL_NOTEBOOK.replace('count(*) as found', 'count(*) + random() as found'),
  network: SQL_NOTEBOOK.replace(
    /```csv[\s\S]*?```/,
    '```ts {#archive read=""}\nexport const rows = await fetch(\'/recording-feed\').then(response => response.json()) as {disc_year: number}[];\n```'
  )
} as const;

/*
 * Tests.
 */

// Published readers consume Chromium-produced records, independently of their own engine.
const test = base.extend({
  page: async ({page, browser}, provide) => {
    if (browser.browserType().name() === 'chromium') {
      await provide(page);
      return;
    }
    const recorder = await chromium.launch({channel: 'chromium'});
    try {
      const context = await recorder.newContext({baseURL: BASE_URL});
      await cacheTestAssets({context});
      try {
        await provide(await context.newPage());
      } finally {
        reportTestAssets({context});
      }
    } finally {
      await recorder.close();
    }
  }
});

test('a recorded library page answers every cell’s first result and each view’s height at its width', async ({
  page
}) => {
  test.setTimeout(RUN_MS + RECORD_MS);
  await preparePageRecording(page);
  await page.goto('/examples/stars');

  const {manifest} = await recordPage(page, {runTimeoutMs: RUN_MS});

  const cells = new Map(manifest.cells);
  const compared = cells.get('compared');
  expect(compared).toMatchObject({status: 'finished', display: {kind: 'table', whole: expect.any(String)}});
  expect([...cells.values()].filter(cell => cell.status !== 'finished')).toEqual([]);
  for (const name of ['glow', 'diagram', 'sky']) {
    const sizing = cells.get(name)?.sizing?.view;
    const frame = await readFrameBox(page, `View of cell ${name}`);
    expect(Math.abs(readHeight(sizing, frame.width) - frame.height), name).toBeLessThanOrEqual(
      HEIGHT_SLACK_PX
    );
  }
});

test('a recorded page with value rows that open and a figure answers both', async ({page}) => {
  test.setTimeout(VALUES_RUN_MS + VALUES_RECORD_MS);
  await preparePageRecording(page);
  await page.goto('/examples/data-cells');

  const {manifest, stuck, unsized} = await recordPage(page, {runTimeoutMs: VALUES_RUN_MS});

  expect({stuck, unsized}).toEqual({stuck: [], unsized: []});
  const cells = new Map(manifest.cells);
  expect(cells.get('lookups')).toMatchObject({
    status: 'finished',
    exports: expect.arrayContaining([expect.objectContaining({name: 'ringed', isExpandable: true})])
  });
  expect(cells.get('moons')).toMatchObject({
    status: 'finished',
    display: {kind: 'figure'},
    sizing: {display: expect.any(Array)}
  });
});

test('a recording names an undrawn figure even when Python and its consumers finish', async ({page}) => {
  test.setTimeout(RUN_MS + VALUES_RECORD_MS);
  await preparePageRecording(page);
  await page.route(DISPLAY_PAGE, route => route.abort());
  await page.goto('/examples/python-packages');
  const {manifest} = await recordPage(page, {runTimeoutMs: RUN_MS});
  const cells = new Map(manifest.cells);
  expect(cells.get('months')).toMatchObject({status: 'failed'});
  expect(cells.get('summary')).toMatchObject({status: 'finished'});
  await expect(
    page.locator('[data-display-cell="months"][role="alert"][data-display-state="failed"]')
  ).toBeVisible({timeout: VALUES_RECORD_MS});
});

for (const variant of ['saved', 'schemaFree', 'random', 'network'] as const) {
  test(`a SQL-fed chart records and first-paints only its deterministic answer: ${variant}`, async ({
    page,
    browser
  }) => {
    test.setTimeout(RUN_MS + RECORD_MS);
    const isDeterministic = ['saved', 'schemaFree'].includes(variant);
    await allowLocalNetwork(page.context());
    await page.route('**/recording-feed', route =>
      route.fulfill({json: [{disc_year: 2006}, {disc_year: 2014}, {disc_year: 2014}]})
    );
    await page.route('**/recording-fixture', route =>
      route.fulfill({
        contentType: 'text/html',
        body: RECORDING_DOCUMENT
      })
    );
    await preparePageRecording(page);
    await page.goto('/recording-fixture');
    await page.waitForFunction(() => 'mountRecording' in window);
    await page.evaluate(
      async ({text, sandboxOrigin}) => {
        await (window as unknown as RecordingWindow).mountRecording(text, sandboxOrigin);
      },
      {
        text: SQL_VARIANTS[variant],
        sandboxOrigin: `http://recording.localhost:${E2E_PORT + 1}`
      }
    );
    // This test requires a picture rather than the recorder's bounded optional attempt.
    const record = await recordPage(page, {runTimeoutMs: RUN_MS, pictureTimeoutMs: RECORD_MS});
    expect({stuck: record.stuck, unsized: record.unsized}).toEqual({stuck: [], unsized: []});
    const chart = new Map(record.manifest.cells).get('chart');
    expect(chart).toMatchObject({
      status: 'finished',
      display: {
        kind: 'figure',
        native: {eligibility: {isEligible: isDeterministic}}
      }
    });
    if (chart?.status !== 'finished' || chart.display?.kind !== 'figure') {
      throw new Error('The SQL-fed chart did not finish.');
    }
    expect(chart.display.image !== undefined).toBe(isDeterministic);
    const liveDrawing = Promise.withResolvers<void>();
    await page.route(DISPLAY_PAGE, async route => {
      await liveDrawing.promise;
      await route.fallback();
    });
    try {
      const html = await page.evaluate(
        record => (window as unknown as RecordingWindow).recordingFixture.restore(record),
        record as RecordedPage
      );
      const context = await browser.newContext({javaScriptEnabled: false});
      try {
        await allowLocalNetwork(context);
        const first = await context.newPage();
        await first.route('**/recording-first', route =>
          route.fulfill({
            contentType: 'text/html',
            body: `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${BASE_URL}/src/index.css">${html}`
          })
        );
        await first.goto(`${BASE_URL}/recording-first`);
        const picture = first.locator('[data-display-cell="chart"] img');
        if (isDeterministic) {
          await expect(picture).toBeVisible();
          expect(await picture.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(
            0
          );
        } else {
          await expect(picture).toHaveCount(0);
          await expect(
            first.locator('[data-display-cell="chart"]').getByRole('status', {name: 'Loading the view…'})
          ).toBeVisible();
        }
        await first.screenshot({path: test.info().outputPath(`sql-${variant}-first.png`)});
      } finally {
        await context.close();
      }
      if (isDeterministic) {
        await changeSqlChartInput(page, liveDrawing.resolve);
      }
    } finally {
      liveDrawing.resolve();
    }
  });
}

test('a library chart without its schema renders and records identically', async ({page}) => {
  test.setTimeout(RUN_MS + RECORD_MS);
  await allowLocalNetwork(page.context());
  const library = await readFile(
    new URL('../../../packages/library/src/notebooks/r-imports.typerion.md', import.meta.url),
    'utf8'
  );
  const chart = library.match(/```ts \{#trend[^\n]*\}\n([\s\S]*?)```/)?.[1];
  if (chart === undefined) {
    throw new Error('The R imports notebook has no trend chart.');
  }
  const text = `---
typerion: 1
title: Library chart fixture
---

\`\`\`ts {#table read=""}
export const frame = [{day: 'Mon', share: 0.25}, {day: 'Tue', share: 0.75}];
\`\`\`
\`\`\`ts {#trend read="output"}
${chart}
\`\`\``;
  await page.route('**/recording-fixture', route =>
    route.fulfill({contentType: 'text/html', body: RECORDING_DOCUMENT})
  );
  await preparePageRecording(page);
  const first = await recordLibraryChart(page, text, 'explicit');
  const second = await recordLibraryChart(
    page,
    text.replace(/\s*\$schema: 'https:\/\/vega.github.io\/schema\/vega-lite\/v6.json',/, ''),
    'defaulted'
  );
  expect(second.picture.equals(first.picture)).toBe(true);
  expect(second.sizing).toEqual(first.sizing);
  expect(second.display.native?.eligibility).toEqual(first.display.native?.eligibility);
});

test('base R records a complete fixed picture for the first reader paint', async ({page, browser}) => {
  await allowLocalNetwork(page.context());
  await page.route('**/recording-fixture', route =>
    route.fulfill({contentType: 'text/html', body: RECORDING_DOCUMENT})
  );
  await preparePageRecording(page);
  await page.goto('/recording-fixture');
  await page.waitForFunction(() => 'mountRecording' in window);
  await page.evaluate(
    ({text, sandboxOrigin}) => (window as unknown as RecordingWindow).mountRecording(text, sandboxOrigin),
    {
      text: `---
typerion: 1
title: Numeric base R
---

\`\`\`r {#base-r read="output"}
plot(1:3, c(2, 4, 3), type="b", main="Daily sales", xlab="Day", ylab="Sales")
\`\`\`
`,
      sandboxOrigin: `http://recording.localhost:${E2E_PORT + 1}`
    }
  );
  const record = await recordPage(page, {runTimeoutMs: RUN_MS, pictureTimeoutMs: RUN_MS});
  expect({stuck: record.stuck, unsized: record.unsized}).toEqual({stuck: [], unsized: []});
  expect(new Map(record.manifest.cells).get('base-r')).toMatchObject({
    status: 'finished',
    display: {
      kind: 'figure',
      native: {layout: 'fixed', eligibility: {isEligible: true}},
      image: {hash: expect.any(String)}
    }
  });
  const html = await page.evaluate(
    record => (window as unknown as RecordingWindow).recordingFixture.restore(record),
    record as RecordedPage
  );
  const context = await browser.newContext({javaScriptEnabled: false});
  try {
    await allowLocalNetwork(context);
    const reader = await context.newPage();
    await reader.route('**/recording-first', route =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${BASE_URL}/src/index.css">${html}`
      })
    );
    await reader.goto(`${BASE_URL}/recording-first`);
    await expect(reader.locator('[data-display-cell="base-r"] img')).toBeVisible();
    await reader.screenshot({path: test.info().outputPath('base-r-first.png')});
  } finally {
    await context.close();
  }
});

/*
 * Helpers.
 */

/** @sideEffect Records a fresh reader and captures its library chart. */
async function recordLibraryChart(page: Page, text: string, variant: 'explicit' | 'defaulted') {
  await page.goto('/recording-fixture');
  await page.waitForFunction(() => 'mountRecording' in window);
  await page.evaluate(
    ({text, sandboxOrigin}) => (window as unknown as RecordingWindow).mountRecording(text, sandboxOrigin),
    {text, sandboxOrigin: `http://recording.localhost:${E2E_PORT + 1}`}
  );
  const record = await recordPage(page, {runTimeoutMs: RUN_MS, pictureTimeoutMs: RECORD_MS});
  expect({
    stuck: record.stuck,
    unsized: record.unsized,
    unfinished: record.manifest.unfinishedOutputs
  }).toEqual({stuck: [], unsized: [], unfinished: []});
  const trend = new Map(record.manifest.cells).get('trend');
  if (trend?.status !== 'finished' || trend.display?.kind !== 'figure') {
    throw new Error('The library chart did not record its figure.');
  }
  expect(trend.display.native).toMatchObject({eligibility: {isEligible: false}});
  const picture = await page.locator('[data-display-cell="trend"]').screenshot({
    path: test.info().outputPath(`r261-a-${variant}.png`)
  });
  return {display: trend.display, sizing: trend.sizing, picture};
}

/**
 * A changed control keeps the picture in its box until the live drawing replaces it.
 * @sideEffect Moves the chart's slider, then lets its held live drawing load.
 */
async function changeSqlChartInput(page: Page, releaseLiveDrawing: () => void): Promise<void> {
  const figure = page.locator('[data-display-cell="chart"]');
  await expect(figure.locator('img')).toBeVisible();
  const before = await figure.boundingBox();
  const slider = page.getByRole('slider', {name: 'Since', exact: true});
  await slider.focus();
  await slider.press('ArrowRight');
  await expect(figure.getByRole('status', {name: 'Loading the view…'})).toHaveCount(0);
  await expect(figure.locator('img')).toBeVisible();
  expect((await figure.boundingBox())?.height).toBe(before?.height);
  await page.screenshot({path: test.info().outputPath('sql-changed-input.png')});
  releaseLiveDrawing();
  await expect(figure).toHaveAccessibleName(/^Planets found since 2006\./);
  await expect(figure.locator('img')).toHaveCount(0);
  expect((await figure.boundingBox())?.height).toBe(before?.height);
}

/** @sideEffect Grants Chromium's permission for the sandbox's local origin. */
async function allowLocalNetwork(context: BrowserContext): Promise<void> {
  if (context.browser()?.browserType().name() !== 'chromium') {
    return;
  }
  await context.grantPermissions(['local-network-access'], {origin: BASE_URL});
}

async function readFrameBox(page: Page, title: string): Promise<{width: number; height: number}> {
  const frame = page.locator(`iframe[title="${title}"]`);
  await frame.scrollIntoViewIfNeeded();
  const box = await frame.boundingBox();
  if (box === null) {
    throw new Error(`${title} has no box.`);
  }
  return box;
}

/** A sizing's height at `width`, rounded up to a whole pixel as the page's styles round it. */
function readHeight(sizing: Sizing | undefined, width: number): number {
  const piece = sizing?.findLast((candidate, index) => index === 0 || candidate.fromWidth <= width);
  if (piece === undefined) {
    throw new Error('The cell recorded no sizing.');
  }
  return Math.ceil(piece.height + piece.slope * (width - piece.fromWidth));
}
