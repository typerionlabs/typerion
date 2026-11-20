import {readFile} from 'node:fs/promises';

import {expect, test} from '@playwright/test';
import type {Locator, Page, Route} from '@playwright/test';
import {replayLibraryFeeds} from '@typerionlabs/library/replays';

import {gotoHydrated} from './page.fixture.ts';

/*
 * Constants.
 */

const STARS_PATH = '/examples/stars';

const STARS_TITLE = 'The colors of stars';

/** Words from the article's first paragraph, which only its prepared text holds. */
const STARS_OPENING = 'On a clear winter night, look at Orion.';
const STARS_SUMMARY = 'Light from heat, and why a star&#x27;s color is its temperature.';
const EDITED_TITLE = 'My own stars';

/** How long a library article's server preparation may take the first time, compile tools included. */
const PREPARE_MS = 60_000;

/** How long one view may take to run and draw, its language's runtime loading included. */
const DRAW_MS = 60_000;

const EARTHQUAKE_FEED = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';

/** When the feed below says it was made, unlike the answer the article's record was made from. */
const FEED_TIME = Date.UTC(2026, 0, 1, 12);

const HTTP_UNAVAILABLE = 503;

/*
 * Tests.
 */

// An article that reads a live feed reads the answer its record was made from, never the network.
test.beforeEach(({page}) => replayLibraryFeeds(page));

test("a library article's text is in the page the server sends, before any code runs", async ({request}) => {
  const response = await request.get(STARS_PATH, {timeout: PREPARE_MS});

  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain(`<title>${STARS_TITLE} · Typerion</title>`);
  expect(html).toContain(STARS_OPENING);
  // The summary its library card shows, and the only description the page names.
  expect(html).toContain(`<meta name="description" content="${STARS_SUMMARY}"`);
  expect(html.match(/<meta name="description"/g)).toHaveLength(1);
  // A link to it previews with its light card, at an absolute address on the app's own origin.
  const origin = new URL(response.url()).origin;
  const image = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1] ?? '';
  expect(image.startsWith(`${origin}/`)).toBe(true);
  expect(html).toContain(`<link rel="canonical" href="${origin}${STARS_PATH}"`);
  expect(html).toContain(`<meta property="og:url" content="${origin}${STARS_PATH}"`);
  expect(html).toContain(`<meta property="og:image:alt" content="The opening view of ${STARS_TITLE}"`);
  const card = await request.get(image);
  expect(card.status()).toBe(200);
  expect(card.headers()['content-type']).toBe('image/webp');
});

test('every view in every library article runs and draws', async ({page}) => {
  await gotoHydrated(page, '/');
  const cards = page.getByRole('main').getByRole('link');
  const paths = await cards.evaluateAll(links =>
    links.map(link => new URL((link as HTMLAnchorElement).href).pathname)
  );
  expect(paths).toContain(STARS_PATH);
  test.setTimeout(paths.length * (PREPARE_MS + DRAW_MS));

  const drawn = [];
  for (const path of paths) {
    // Scrolling before the page takes over is undone by the router's own scroll restoration.
    await gotoHydrated(page, path);
    const views = await page.locator('iframe[title^="View of cell "]').all();
    for (const view of views) {
      await view.scrollIntoViewIfNeeded();
      // A view that reported its height has drawn.
      await expect
        .poll(() => view.evaluate(frame => frame.style.getPropertyValue('--view-height')), {timeout: DRAW_MS})
        .not.toBe('');
    }
    await expect(page.getByText('Loading the view…')).toHaveCount(0);
    drawn.push(...views);
  }
  expect(drawn.length).toBeGreaterThan(0);
});

for (const {name: notebookName, title} of [
  {name: 'over-time-and-spread', title: 'Over time and spread'},
  {name: 'comparing', title: 'Comparing'}
]) {
  test(`the ${notebookName} article runs and draws every chart as the reader reaches it`, async ({page}) => {
    const source = await readFile(
      new URL(`../../../packages/library/src/notebooks/${notebookName}.typerion.md`, import.meta.url),
      'utf8'
    );
    const charts = [...source.matchAll(/^```(?:ts|python|r) \{#([\w-]+)/gm)];
    test.setTimeout(charts.length * DRAW_MS);
    await gotoHydrated(page, `/examples/${notebookName}`);
    await expect(page.getByRole('heading', {name: title, exact: true})).toBeVisible();
    for (const [, name] of charts) {
      const cell = page.getByRole('listitem', {name: `Cell ${name}`, exact: true});
      await cell.scrollIntoViewIfNeeded();
      const frame = cell.frameLocator(`iframe[title="Figure of cell ${name}"]`);
      await expect(frame.locator('[data-display] svg').first()).toBeVisible({timeout: DRAW_MS});
      await expect(readProblems(cell)).toHaveCount(0);
    }
  });
}

test('the charts article draws each library and its Python-fed 3D scene when reached', async ({
  page
}, testInfo) => {
  const charts = [
    'vega',
    'altair',
    'matplotlib',
    'base',
    'lattice',
    'ggplot',
    'kinds',
    'series-vega',
    'series-matplotlib',
    'series-plotly',
    'series-ggplot',
    'rain',
    'months',
    'warm',
    'scatter',
    'interactive',
    'zoom-matplotlib',
    'lasso',
    'scatter-3d',
    'ggplotly'
  ];
  test.setTimeout(charts.length * DRAW_MS);
  await gotoHydrated(page, '/examples/charts');
  await expect(page.getByRole('heading', {name: 'Charts', exact: true})).toBeVisible();
  for (const name of charts) {
    const cell = page.getByRole('listitem', {name: `Cell ${name}`, exact: true});
    await cell.scrollIntoViewIfNeeded();
    const figure = cell.locator(`iframe[title="Figure of cell ${name}"]`);
    await expect(figure).toBeAttached({timeout: DRAW_MS});
    await figure.scrollIntoViewIfNeeded();
    await expect(
      figure.contentFrame().locator('[data-display] svg, [data-display] canvas').first()
    ).toBeVisible({timeout: DRAW_MS});
    await expect(readProblems(cell)).toHaveCount(0);
  }
  const scene = page.getByRole('listitem', {name: 'Cell scene', exact: true});
  await scene.scrollIntoViewIfNeeded();
  const view = scene.locator('iframe[title="View of cell scene"]');
  await view.scrollIntoViewIfNeeded();
  await expect(view.contentFrame().locator('canvas')).toBeVisible({timeout: DRAW_MS});
  await expect(readProblems(page)).toHaveCount(0);
  await page.screenshot({path: testInfo.outputPath('charts-scene.png')});
});

test('the exoplanets article runs its catalogue, charts and habitable-zone calculation', async ({
  page
}, testInfo) => {
  test.setTimeout(PREPARE_MS + DRAW_MS * 5);
  await gotoHydrated(page, '/examples/exoplanets');
  const catalogue = page.getByRole('listitem', {name: 'Cell catalogue', exact: true});
  await catalogue.scrollIntoViewIfNeeded();
  await expect(catalogue.getByRole('cell', {name: '55 Cnc b', exact: true})).toBeVisible({
    timeout: DRAW_MS
  });
  for (const name of ['discoveries', 'sizes']) {
    const cell = page.getByRole('listitem', {name: `Cell ${name}`, exact: true});
    await cell.scrollIntoViewIfNeeded();
    await expect(
      cell.frameLocator(`iframe[title="Figure of cell ${name}"]`).locator('[data-display] svg').first()
    ).toBeVisible({timeout: DRAW_MS});
    await expect(readProblems(cell)).toHaveCount(0);
  }
  const band = page.getByRole('listitem', {name: 'Cell band', exact: true});
  await band.scrollIntoViewIfNeeded();
  await expect(band).toContainText('0.47', {timeout: DRAW_MS});
  await expect(band).toContainText('0.87');
  const explorer = page.getByRole('listitem', {name: 'Cell explorer', exact: true});
  await explorer.scrollIntoViewIfNeeded();
  await expect(explorer.frameLocator('iframe[title="View of cell explorer"]').locator('canvas')).toBeVisible({
    timeout: DRAW_MS
  });
  await expect(explorer).toContainText('7 planets round', {timeout: DRAW_MS});
  await page.screenshot({path: testInfo.outputPath('exoplanets.png'), fullPage: true});
});

test('the TypeScript imports article reads the Python library data when reached', async ({page}) => {
  test.setTimeout(PREPARE_MS + DRAW_MS * 3);
  await gotoHydrated(page, '/examples/typescript-imports');
  const systems = page.getByRole('listitem', {name: 'Cell planet-systems', exact: true});
  await systems.scrollIntoViewIfNeeded();
  await expect(systems.getByRole('cell', {name: 'TRAPPIST-1', exact: true})).toBeVisible({
    timeout: DRAW_MS * 3
  });
  await expect(readProblems(page)).toHaveCount(0);
});

test('the Python imports article carries Python values, a PyPI package and two notebooks when reached', async ({
  page
}) => {
  const cells = ['gauge', 'week', 'units', 'busiest', 'rigel', 'earth-warm'];
  test.setTimeout(PREPARE_MS + DRAW_MS * (cells.length + 2));
  await gotoHydrated(page, '/examples/python-imports');
  for (const name of cells) {
    await page.getByRole('listitem', {name: `Cell ${name}`, exact: true}).scrollIntoViewIfNeeded();
  }
  const text = page.getByRole('listitem', {name: 'Cell text', exact: true});
  await text.scrollIntoViewIfNeeded();
  await expect(text).toContainText('the slider is at 40%', {timeout: DRAW_MS * 3});
  await expect(text).toContainText(/share of a 2 L bottle is 3\.4 cup/u, {timeout: DRAW_MS * 3});
  const rigel = page.getByRole('listitem', {name: 'Cell rigel', exact: true});
  await rigel.scrollIntoViewIfNeeded();
  await expect(rigel).toContainText(/Rigel measures [\d,]+ K\./u, {timeout: DRAW_MS * 3});
  const warm = page.getByRole('listitem', {name: 'Cell earth-warm', exact: true});
  await warm.scrollIntoViewIfNeeded();
  await expect(warm.getByRole('cell', {name: 'Sirius', exact: true})).toBeVisible({timeout: DRAW_MS * 3});
  await expect(readProblems(page)).toHaveCount(0);
});

test('the R imports article carries R values into TypeScript, a chart and text when reached', async ({
  page
}) => {
  const cells = ['gauge', 'week', 'table', 'bottle', 'model', 'predicted', 'busiest', 'trend'];
  test.setTimeout(PREPARE_MS + DRAW_MS * (cells.length + 2));
  await gotoHydrated(page, '/examples/r-imports');
  for (const name of cells) {
    await page.getByRole('listitem', {name: `Cell ${name}`, exact: true}).scrollIntoViewIfNeeded();
  }
  const trend = page.getByRole('listitem', {name: 'Cell trend', exact: true});
  const figure = trend.locator('iframe[title="Figure of cell trend"]');
  await expect(figure).toBeAttached({timeout: DRAW_MS * 3});
  await figure.scrollIntoViewIfNeeded();
  await expect(
    figure.contentFrame().locator('[data-display] svg, [data-display] canvas').first()
  ).toBeVisible({
    timeout: DRAW_MS
  });
  const text = page.getByRole('listitem', {name: 'Cell text', exact: true});
  await text.scrollIntoViewIfNeeded();
  await expect(text).toContainText('the slider is at 40%', {timeout: DRAW_MS * 3});
  await expect(text).toContainText(/share of a 2 L bottle is\s+3\.4 cups/u, {timeout: DRAW_MS * 3});
  await expect(text).toContainText(/added 3\.93 feet/u);
  await expect(readProblems(page)).toHaveCount(0);
});

test('the files article reads its samples and a reader’s own text', async ({page}) => {
  await gotoHydrated(page, '/examples/files');
  for (const name of ['ts-csv', 'py-csv', 'r-csv']) {
    const cell = page.getByRole('listitem', {name: `Cell ${name}`, exact: true});
    await cell.scrollIntoViewIfNeeded();
    await expect(cell.getByRole('cell', {name: 'Jan', exact: true})).toBeVisible({timeout: DRAW_MS});
  }
  const palette = page.getByRole('listitem', {name: 'Cell palette', exact: true});
  await palette.scrollIntoViewIfNeeded();
  await expect(palette.getByRole('slider', {name: 'Colors', exact: true})).toHaveValue('6', {
    timeout: DRAW_MS
  });
  const words = page.getByRole('listitem', {name: 'Cell words', exact: true});
  await words.scrollIntoViewIfNeeded();
  // The record's file input is held until the cell's own run draws the one a file reaches.
  const input = words.locator('input[type="file"]');
  await expect(input).toBeEnabled({timeout: DRAW_MS});
  await input.setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Rain rain sunshine')
  });
  const count = page.getByRole('listitem', {name: 'Cell word-count', exact: true});
  await count.scrollIntoViewIfNeeded();
  await expect(count).toHaveText('Words in it: 3.', {timeout: DRAW_MS});
});

test('the R packages article runs supported packages and shows its deliberate Arrow error', async ({
  page
}) => {
  await gotoHydrated(page, '/examples/r-packages');
  for (const [name, result] of [
    ['weekdays', 'Mon'],
    ['kinds', 'clear']
  ]) {
    const cell = page.getByRole('listitem', {name: `Cell ${name}`, exact: true});
    await cell.scrollIntoViewIfNeeded();
    await expect(cell.getByRole('list', {name: 'Console output'})).toContainText(result, {
      timeout: DRAW_MS
    });
  }
  const columns = page.getByRole('listitem', {name: 'Cell columns', exact: true});
  await columns.scrollIntoViewIfNeeded();
  await expect(readCellError(columns, 'columns')).toContainText('arrow', {timeout: DRAW_MS});
});

test('a front-page card opens its article, and Edit a copy opens a draft of it', async ({page, isMobile}) => {
  await gotoHydrated(page, '/');
  await page.getByRole('main').getByRole('link', {name: STARS_TITLE}).click();

  await expect(page).toHaveURL(STARS_PATH, {timeout: PREPARE_MS});
  await expect(page.getByText(STARS_OPENING)).toBeVisible();
  // A phone's page bar folds its actions into one menu.
  if (isMobile) {
    await page.getByRole('button', {name: 'More actions'}).click();
    await page.getByRole('menuitem', {name: 'Edit a copy'}).click();
  } else {
    await page.getByRole('button', {name: 'Edit a copy'}).click();
  }

  await expect(page).toHaveURL(/\/drafts\/[^/]+\/edit$/);
  await expect(page.getByRole('textbox', {name: 'Title'})).toHaveValue(`Copy of ${STARS_TITLE}`);
});

test('an edited copy keeps its edit through a reload, and the article and a second copy stay as they were', async ({
  page,
  isMobile
}) => {
  const editACopy = async (): Promise<string> => {
    await gotoHydrated(page, STARS_PATH);
    await expect(page.getByText(STARS_OPENING)).toBeVisible({timeout: PREPARE_MS});
    // A phone's page bar folds its actions into one menu.
    if (isMobile) {
      await page.getByRole('button', {name: 'More actions'}).click();
      await page.getByRole('menuitem', {name: 'Edit a copy'}).click();
    } else {
      await page.getByRole('button', {name: 'Edit a copy'}).click();
    }
    await expect(page).toHaveURL(/\/drafts\/[^/]+\/edit$/);
    return page.url();
  };
  const title = page.getByRole('textbox', {name: 'Title'});

  const firstCopy = await editACopy();
  await expect(title).toHaveValue(`Copy of ${STARS_TITLE}`);
  await title.fill(EDITED_TITLE);
  await expect(page.getByText('Saved', {exact: true})).toBeVisible();
  await page.reload();
  await expect(title).toHaveValue(EDITED_TITLE);

  const secondCopy = await editACopy();
  expect(secondCopy).not.toBe(firstCopy);
  await expect(title).toHaveValue(`Copy of ${STARS_TITLE}`);

  await gotoHydrated(page, firstCopy);
  await expect(title).toHaveValue(EDITED_TITLE);
});

test('a constants set shows its values and the sources they rest on', async ({page}) => {
  await gotoHydrated(page, '/math/constants');

  const constants = page.getByRole('list', {name: 'Constants'});
  await expect(constants.getByRole('listitem').first()).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Sources'})).toBeVisible();
});

test("an article's old editor address moves to it for good, and an address the library lacks isn't there", async ({
  request
}) => {
  const moved = await request.get(`${STARS_PATH}/edit`, {maxRedirects: 0});
  expect(moved.status()).toBe(308);
  expect(new URL(moved.headers().location ?? '', 'http://app').pathname).toBe(STARS_PATH);

  const missing = await request.get('/examples/not-in-the-library');
  expect(missing.status()).toBe(404);
  const missingHtml = await missing.text();
  expect(missingHtml).toContain('No such node');
  expect(missingHtml).toContain('Nothing lives at <code>examples/not-in-the-library</code>.');
});

for (const name of ['chart-types', 'more-chart-types']) {
  test(`the old ${name} address moves permanently to the weather article and draws`, async ({
    page,
    request
  }) => {
    const oldPath = `/examples/${name}`;
    const destination = '/examples/over-time-and-spread';
    const moved = await request.get(oldPath, {maxRedirects: 0});
    expect(moved.status()).toBe(301);
    expect(new URL(moved.headers().location ?? '', 'http://app').pathname).toBe(destination);
    await gotoHydrated(page, oldPath);
    await expect(page).toHaveURL(destination);
    await expect(page.getByRole('heading', {name: 'Over time and spread', exact: true})).toBeVisible();
    const cell = page.getByRole('listitem', {name: 'Cell line-vega', exact: true});
    await cell.scrollIntoViewIfNeeded();
    await expect(
      cell.frameLocator('iframe[title="Figure of cell line-vega"]').locator('[data-display] svg')
    ).toBeVisible({timeout: DRAW_MS});
  });
}

test('the sweep swings the drawn angle, and a keyboard or touch slider move stops it', async ({
  page,
  isMobile
}) => {
  const errors: {messages: readonly string[]} = {messages: []};
  page.on('pageerror', error => {
    errors.messages = [...errors.messages, error.message];
  });
  await gotoHydrated(page, '/examples/phyllotaxis');
  const spiral = page.getByRole('listitem', {name: 'Cell spiral', exact: true});
  const drawn = spiral.getByLabel('Readout of cell spiral', {exact: true});
  await expect(drawn).toHaveText(/^137\.5\d\d°$/, {timeout: DRAW_MS});
  const resting = await drawn.innerText();

  const play = spiral.getByRole('button', {name: 'Play sweep', exact: true});
  if (isMobile) {
    await play.tap();
  } else {
    await play.click();
  }
  await expect(spiral.getByRole('button', {name: 'Pause sweep', exact: true})).toBeVisible();
  await expect(drawn).not.toHaveText(resting);

  const angle = spiral.getByRole('slider', {name: 'Angle between seeds', exact: true});
  if (isMobile) {
    await moveSliderToEndByTouch(page, angle);
  } else {
    await angle.focus();
    await page.keyboard.press('End');
  }
  await expect(angle).toHaveValue('150');
  await expect(play).toBeVisible();
  await expect(drawn).toHaveText('150.000°');
  expect(errors.messages).toEqual([]);
});

test('the live earthquakes article replaces its record with the feed it fetches, and keeps zero and negative magnitudes', async ({
  page
}) => {
  await page.route(EARTHQUAKE_FEED, answerEarthquakes);
  await gotoHydrated(page, '/examples/forecast');
  const table = page.getByRole('listitem', {name: 'Cell earthquake-table', exact: true});
  await table.scrollIntoViewIfNeeded();
  await expect(table.getByRole('cell', {name: 'Zero magnitude event', exact: true})).toBeVisible({
    timeout: DRAW_MS
  });
  await expect(table.getByRole('row').filter({hasText: 'Zero magnitude event'})).toContainText('0');
  await expect(table.getByRole('row').filter({hasText: 'Negative magnitude event'})).toContainText('-1');
  await expect(table.getByRole('row').filter({hasText: 'Unknown magnitude event'})).toBeVisible();
  await expect(page.getByRole('listitem', {name: 'Cell latest', exact: true})).toContainText(
    '3 events in the feed generated at 2026-01-01T12:00:00.000Z.'
  );

  const chart = page.getByRole('listitem', {name: 'Cell earthquake-chart', exact: true});
  await chart.scrollIntoViewIfNeeded();
  const points = chart
    .frameLocator('iframe[title="Figure of cell earthquake-chart"]')
    .locator('.mark-symbol.role-mark path');
  await expect(points).toHaveCount(2, {timeout: DRAW_MS});
  await expect(readProblems(page)).toHaveCount(0);
});

test('the live earthquakes article says why the feed failed, and runs again once it answers', async ({
  page
}) => {
  const feed = {answer: 'unreachable' as 'unreachable' | 'unavailable' | 'answering'};
  await page.route(EARTHQUAKE_FEED, async route => {
    if (feed.answer === 'unreachable') {
      await route.abort('internetdisconnected');
      return;
    }
    if (feed.answer === 'unavailable') {
      await route.fulfill({
        status: HTTP_UNAVAILABLE,
        headers: {'access-control-allow-origin': '*'},
        body: ''
      });
      return;
    }
    await answerEarthquakes(route);
  });
  await gotoHydrated(page, '/examples/forecast');
  const fetching = page.getByRole('listitem', {name: 'Cell fetch-earthquakes', exact: true});
  await fetching.scrollIntoViewIfNeeded();
  await expect(readCellError(fetching, 'fetch-earthquakes')).toContainText(
    "Couldn't reach the USGS earthquake feed. Check your connection, then run this cell again.",
    {timeout: DRAW_MS}
  );

  feed.answer = 'unavailable';
  await fetching.getByRole('button', {name: 'Run again cell fetch-earthquakes', exact: true}).click();
  await expect(readCellError(fetching, 'fetch-earthquakes')).toContainText(
    'The USGS earthquake feed answered with an error (503). Run this cell again in a minute.',
    {timeout: DRAW_MS}
  );

  feed.answer = 'answering';
  await fetching.getByRole('button', {name: 'Run again cell fetch-earthquakes', exact: true}).click();
  await expect(readProblems(fetching)).toHaveCount(0, {timeout: DRAW_MS});
  const table = page.getByRole('listitem', {name: 'Cell earthquake-table', exact: true});
  await table.scrollIntoViewIfNeeded();
  await expect(table.getByRole('cell', {name: 'Zero magnitude event', exact: true})).toBeVisible({
    timeout: DRAW_MS
  });
});

/*
 * Helpers.
 */

/** A cell's error on a read page, by the name its group carries. */
function readCellError(cell: Locator, cellName: string): Locator {
  return cell.getByRole('group', {name: `Error of cell ${cellName}`, exact: true});
}

/** Everything in `scope` that reports a problem: an alert, or a cell's error. */
function readProblems(scope: Page | Locator): Locator {
  return scope.getByRole('alert').or(scope.getByRole('group', {name: /^Error of cell /}));
}

/** @sideEffect Drags a slider's thumb to its upper bound with browser touch input. */
async function moveSliderToEndByTouch(page: Page, slider: Locator): Promise<void> {
  await slider.scrollIntoViewIfNeeded();
  const points = await slider.evaluate((input: HTMLInputElement) => {
    const box = input.getBoundingClientRect();
    const fraction = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min));
    const y = box.y + box.height / 2;
    return {
      start: {x: box.x + box.width * fraction, y},
      end: {x: box.right - 1, y}
    };
  });
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [points.start]});
    await session.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [points.end]});
  } finally {
    await session.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await session.detach();
  }
}

/**
 * Answers the earthquake feed with three events: one of magnitude zero, one below it, one unknown.
 * @sideEffect Fulfills `route`.
 */
async function answerEarthquakes(route: Route): Promise<void> {
  await route.fulfill({
    headers: {'access-control-allow-origin': '*'},
    json: {
      type: 'FeatureCollection',
      metadata: {generated: FEED_TIME},
      features: [
        {id: 'zero', mag: 0, place: 'Zero magnitude event'},
        {id: 'negative', mag: -1, place: 'Negative magnitude event'},
        {id: 'unknown', mag: null, place: 'Unknown magnitude event'}
      ].map(({id, mag, place}) => ({
        type: 'Feature',
        id,
        properties: {
          mag,
          place,
          time: FEED_TIME,
          url: `https://earthquake.usgs.gov/earthquakes/eventpage/${id}`
        },
        geometry: {type: 'Point', coordinates: [-120, 40, 5]}
      }))
    }
  });
}
