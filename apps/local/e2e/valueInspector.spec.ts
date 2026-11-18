import {expect, test} from '@playwright/test';
import type {Locator, Page} from '@playwright/test';

import {gotoHydrated, openNotebookText, waitForHydration} from './page.fixture.ts';

/*
 * Constants.
 */

/** Python and R start cold, which a first run waits on. */
const LOAD_MS = 180_000;

const HEADER = '---\ntyperion: 1\ntitle: Inspected values\n---\n';

const NOTEBOOK =
  HEADER +
  `
\`\`\`ts {#weather}
export const forecast = {city: 'Seattle', hours: [{hour: 1, high: 11.5}, {hour: 2, high: 12}]};
export const ranAt = performance.now();
\`\`\`

\`\`\`py {#tides}
tides = {"port": "Tacoma", "heights": [2.1, 3.4]}
__all__ = ["tides"]
\`\`\`

\`\`\`r {#moons}
#' @export
moons <- list(planet = "Saturn", count = 274)
\`\`\`
`;

/** A library article whose cell shows its values as text, which its record holds from the start. */
const RECORDED_ARTICLE = '/examples/data-cells';

/*
 * Tests.
 */

test('a TypeScript object, a Python dict and an R list open level by level, and stay open through a rerun', async ({
  page
}) => {
  test.setTimeout(LOAD_MS * 2);
  const errors = collectErrors(page);
  await openNotebookText(page, 'inspected.typerion.md', NOTEBOOK);
  // Each cell's own Run, which a phone keeps in view as it folds Run all into its menu. Each waits for
  // the one before, so a press never replaces a run still under way.
  await runCell(page, 'weather');
  const forecast = readRow(page, 'weather', 'forecast');
  await forecast.click();
  await readRow(page, 'weather', 'hours').click();
  await expect(readRow(page, 'weather', '0')).toContainText('{hour: 1, high: 11.5}');
  await runCell(page, 'tides');
  await readRow(page, 'tides', 'tides').click();
  await expect(readRow(page, 'tides', 'port')).toContainText('"Tacoma"');
  await runCell(page, 'moons');
  await readRow(page, 'moons', 'moons').click();
  await expect(readRow(page, 'moons', 'planet')).toContainText('Saturn');

  const ranAt = readRow(page, 'weather', 'ranAt');
  const firstRun = await ranAt.getAttribute('aria-label');
  await page.getByRole('button', {name: 'Run cell weather', exact: true}).click();
  await expect(ranAt).not.toHaveAttribute('aria-label', firstRun ?? '');
  await expect(forecast).toHaveAttribute('aria-expanded', 'true');
  await expect(readRow(page, 'weather', '0')).toContainText('{hour: 1, high: 11.5}');
  expect(errors).toEqual([]);
});

test('a recorded article shows its values before its runtime loads, and they open once it runs', async ({
  page
}) => {
  test.setTimeout(LOAD_MS);
  const errors = collectErrors(page);
  await page.route(/\/runtime\.html(?:\?|$)/, route => route.abort());
  await gotoHydrated(page, RECORDED_ARTICLE);
  const recorded = page.getByLabel('Values of cell lookups', {exact: true});
  await expect(recorded.getByLabel(/^ringed = /)).toContainText('["Jupiter", "Saturn"');

  await page.unrouteAll({behavior: 'ignoreErrors'});
  await gotoHydrated(page, RECORDED_ARTICLE);
  // A reader's cells run as they near the screen.
  await page.getByRole('listitem', {name: 'Cell lookups', exact: true}).scrollIntoViewIfNeeded();
  const live = page.getByRole('treegrid', {name: 'Values of cell lookups', exact: true});
  const ringed = live.getByRole('row', {name: /^ringed/});
  await expect(ringed).toHaveAttribute('aria-expanded', 'false', {timeout: LOAD_MS});
  await ringed.click();
  await expect(live.getByRole('row', {name: /^0/})).toContainText('"Jupiter"');
  expect(errors).toEqual([]);
});

test("a recorded article's value rows hold their place as the page hydrates and the tree takes over", async ({
  page
}) => {
  test.setTimeout(LOAD_MS);
  // No runtime, so what's measured is the page hydrating and the tree taking over, and never a live
  // run, whose value can open where the record's could not.
  await page.route(/\/runtime\.html(?:\?|$)/, route => route.abort());
  const gate = Promise.withResolvers<void>();
  await page.route('**/*', async route => {
    if (route.request().resourceType() === 'script') {
      await gate.promise;
    }
    await route.fallback();
  });
  await page.goto(RECORDED_ARTICLE, {waitUntil: 'commit'});
  const values = page.getByLabel('Values of cell lookups', {exact: true});
  const ringed = values.getByLabel(/^ringed = /);
  await expect(values.getByRole('listitem').first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  const before = await readPageBox(ringed);

  gate.resolve();
  await waitForHydration(page);
  await ringed.scrollIntoViewIfNeeded();
  await expect(page.getByRole('treegrid', {name: 'Values of cell lookups', exact: true})).toBeVisible();

  expect(await readPageBox(ringed)).toEqual(before);
});

test('a recorded value that its live run finds can open moves nothing, its row nor the cell below', async ({
  page
}) => {
  test.setTimeout(LOAD_MS);
  // The library's record predates the inspector, so it says no value opens until the live run does.
  const runtime = Promise.withResolvers<void>();
  await page.route(/\/runtime\.html(?:\?|$)/, async route => {
    await runtime.promise;
    await route.fallback();
  });
  await gotoHydrated(page, RECORDED_ARTICLE);
  const cell = page.getByRole('listitem', {name: 'Cell lookups', exact: true});
  await cell.scrollIntoViewIfNeeded();
  const values = page.getByRole('treegrid', {name: 'Values of cell lookups', exact: true});
  const ringed = values.getByRole('row', {name: /^ringed = /});
  await expect(ringed).not.toHaveAttribute('aria-expanded');
  const below = cell.locator('xpath=following-sibling::*[1]');
  const before = [await readPageBox(ringed), await readPageBox(below)];

  runtime.resolve();
  await expect(ringed).toHaveAttribute('aria-expanded', 'false', {timeout: LOAD_MS});

  expect([await readPageBox(ringed), await readPageBox(below)]).toEqual(before);
});

/*
 * Helpers.
 */

/** An element's box on the page, not the screen, so a scroll between two reads moves nothing. */
async function readPageBox(locator: Locator): Promise<readonly number[]> {
  return locator.evaluate(element => {
    const box = element.getBoundingClientRect();
    return [box.left + window.scrollX, box.top + window.scrollY, box.width, box.height];
  });
}

async function runCell(page: Page, cellName: string): Promise<void> {
  await page.getByRole('button', {name: `Run cell ${cellName}`, exact: true}).click();
  await expect(page.getByRole('treegrid', {name: `Exports of cell ${cellName}`, exact: true})).toBeVisible({
    timeout: LOAD_MS
  });
}

function readRow(page: Page, cellName: string, label: string): Locator {
  return page
    .getByRole('treegrid', {name: `Exports of cell ${cellName}`, exact: true})
    .getByRole('row', {name: new RegExp(`^${label}\\b`)})
    .first();
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  return errors;
}
