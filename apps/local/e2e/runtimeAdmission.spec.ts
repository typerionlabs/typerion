import type {Locator, Page} from '@playwright/test';

import {choosePreview, gotoHydrated, openNotebookText, waitForStillPage} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type EngineRequests = {python: number; r: number};

/*
 * Constants.
 */

const ARTICLE = '/examples/data-cells';
const SCREEN = {width: 1280, height: 400};
const START_MS = 120_000;
const PYTHON_URL = /\/pyodide\//;
const R_URL = /^https:\/\/webr\.r-wasm\.org\//;
const GIANTS_OUTPUT = 'The gas giants have 408 known moons between them.';
const R_OUTPUT = '4 planets have rings, with 453 known moons between them.';
const PROSE_PARAGRAPHS = 100;

/*
 * Tests.
 */

for (const connection of ['4g', '3g'] as const) {
  test(`a ${connection} recorded reader shows reached Python and R results without starting either engine`, async ({
    page
  }) => {
    await page.setViewportSize(SCREEN);
    await emulateConnection(page, connection);
    const requests = watchEngines(page);
    await watchStartedCells(page);
    await gotoHydrated(page, ARTICLE);
    await expect(
      page.getByRole('listitem', {name: 'Cell planets', exact: true}).getByRole('table')
    ).toBeVisible();

    for (const [name, output] of [
      ['giants', GIANTS_OUTPUT],
      ['ringed', R_OUTPUT]
    ]) {
      const cell = page.getByRole('listitem', {name: `Cell ${name}`, exact: true});
      await cell.scrollIntoViewIfNeeded();
      await expect(cell.getByRole('list', {name: 'Console output'})).toContainText(output);
    }
    await waitForStillPage(page);
    await expect(page.getByTitle('Notebook runtime', {exact: true})).not.toHaveAttribute('src');
    expect(requests).toEqual({python: 0, r: 0});
    expect(await readStartedCells(page)).toEqual([]);
  });
}

test('opening a slow-connection draft runs offscreen Python and R and Preview retains both results', async ({
  page
}) => {
  test.setTimeout(START_MS * 3);
  await page.setViewportSize(SCREEN);
  await emulateConnection(page, '3g');
  const requests = watchEngines(page);
  const distance = Array.from(
    {length: PROSE_PARAGRAPHS},
    () => 'A paragraph before the language cells.'
  ).join('\n\n');
  await openNotebookText(
    page,
    'admission.typerion.md',
    [
      '---\ntyperion: 1\ntitle: Language admission\n---',
      '<!-- cell distance -->\n\n' + distance,
      '```python {#snake}\nanswer = 42\n__all__ = ["answer"]\n```',
      "```r {#letter}\n#' @export\nanswer <- 43\n```"
    ].join('\n\n')
  );
  for (const name of ['snake', 'letter']) {
    const cell = page.getByRole('article', {name: `Cell ${name}`, exact: true});
    await expect
      .poll(() => cell.evaluate(element => element.getBoundingClientRect().top))
      .toBeGreaterThan(SCREEN.height);
    await expect(cell.locator('header > [role="status"][title]')).toHaveAttribute('title', /^Ran in/, {
      timeout: START_MS
    });
  }
  expect(requests.python).toBeGreaterThan(0);
  expect(requests.r).toBeGreaterThan(0);
  await choosePreview(page);
  for (const [name, value] of [
    ['snake', '42'],
    ['letter', '43']
  ]) {
    await page.getByRole('listitem', {name: `Cell ${name}`, exact: true}).scrollIntoViewIfNeeded();
    await expect(readValues(page, name)).toContainText(value);
  }
});

/*
 * Helpers.
 */

/**
 * A cell's values as shown: the resting rows, or the tree once it has drawn. Both carry the name for a
 * moment, while the tree draws hidden, so only the visible one counts.
 */
function readValues(page: Page, cellName: string): Locator {
  return page.locator(`[aria-label="Values of cell ${cellName}"]`).filter({visible: true});
}

/** @sideEffect Installs a simulated Network Information API before the page loads. */
async function emulateConnection(page: Page, effectiveType: '3g' | '4g'): Promise<void> {
  await page.addInitScript(grade => {
    Object.defineProperty(navigator, 'connection', {value: {effectiveType: grade, saveData: false}});
  }, effectiveType);
}

/** @sideEffect Counts real interpreter requests independently of upstream execution. */
function watchEngines(page: Page): EngineRequests {
  const requests = {python: 0, r: 0};
  page.on('request', request => {
    const url = request.url();
    if (PYTHON_URL.test(url)) {
      requests.python += 1;
    }
    if (R_URL.test(url)) {
      requests.r += 1;
    }
  });
  return requests;
}

/**
 * Keeps the name of each cell the page's runtime says it started, from the messages it posts the page.
 * @sideEffect Listens to the page's messages from before it loads.
 */
async function watchStartedCells(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const started: string[] = [];
    Object.assign(window, {startedCells: started});
    window.addEventListener('message', ({data}: MessageEvent<unknown>) => {
      const event = (data as {event?: {type?: unknown; name?: unknown}} | null)?.event;
      if (event?.type === 'cell-started' && typeof event.name === 'string') {
        started.push(event.name);
      }
    });
  });
}

function readStartedCells(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => [...((window as unknown as {startedCells?: string[]}).startedCells ?? [])]);
}
