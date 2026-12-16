import type {Locator, Page} from '@playwright/test';

import {
  choosePreview,
  readSavedStatus,
  gotoHydrated,
  LANGUAGE_LOAD_MS,
  openNotebookText,
  waitForHydration
} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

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

test('reference values keep their published digits in compact and expanded previews', async ({page}) => {
  await openNotebookText(
    page,
    'reference-values.typerion.md',
    HEADER +
      `
\`\`\`ts {#constants}
import {STEFAN_BOLTZMANN_CONSTANT, SPEED_OF_LIGHT} from 'typerion:constants/physics';
import {GOLDEN_RATIO} from 'typerion:constants/math';
export const reference = {sigma: STEFAN_BOLTZMANN_CONSTANT, c: SPEED_OF_LIGHT, phi: GOLDEN_RATIO};
\`\`\`
`
  );
  const reference = readRow(page, 'constants', 'reference');
  await expect(reference).toContainText('5.670374419 × 10⁻⁸');
  await expect(reference).toContainText('299792458');
  await expect(reference).toContainText('1.618033988749895');
  await reference.click();
  await expect(readRow(page, 'constants', 'sigma')).toContainText('5.670374419 × 10⁻⁸');
  await expect(readRow(page, 'constants', 'phi')).toContainText('1.618033988749895');
});

test('authored data keeps its numeric precision in the editable grid, read table and importing cell', async ({
  page
}) => {
  await openNotebookText(
    page,
    'authored-precision.typerion.md',
    HEADER +
      `
\`\`\`csv {#measured}
value
1.618033988749895
5.670374419e-8
\`\`\`

\`\`\`ts {#imported}
import {rows} from 'cell:measured';
export const phi = rows[0].value;
export const sigma = rows[1].value;
\`\`\`
`
  );
  const grid = page.getByRole('grid', {name: 'Data of cell measured', exact: true});
  await expect(grid.getByRole('gridcell', {name: '1.618033988749895', exact: true})).toBeVisible();
  await expect(grid.getByRole('gridcell', {name: '5.670374419 × 10⁻⁸', exact: true})).toBeVisible();
  await runCell(page, 'imported');
  await expect(readRow(page, 'imported', 'phi')).toContainText('1.618033988749895');
  await expect(readRow(page, 'imported', 'sigma')).toContainText('5.670374419 × 10⁻⁸');
  await choosePreview(page);
  const values = page
    .getByRole('region', {name: 'Output of cell measured', exact: true})
    .getByRole('table')
    .getByRole('cell');
  await expect(values.nth(0)).toHaveText('1.618033988749895');
  await expect(values.nth(1)).toHaveText('5.670374419 × 10⁻⁸');
  const imported = page.getByLabel('Values of cell imported', {exact: true}).filter({visible: true});
  await expect(imported.getByRole('row', {name: /^phi = /})).toContainText('1.618033988749895');
  await expect(imported.getByRole('row', {name: /^sigma = /})).toContainText('5.670374419 × 10⁻⁸');
});

test('the Observable slider fix preserves the initial value and produces a working control', async ({
  page
}) => {
  await openNotebookText(
    page,
    'slider-options.typerion.md',
    `${HEADER}\n\`\`\`ts {#multiplier}\nimport {slider} from 'typerion:input';\nexport const multiplier = slider([0, 3], {value: 1, step: 0.1, label: 'Multiplier'});\n\`\`\`\n`
  );
  const cell = page.getByRole('article', {name: 'Cell multiplier', exact: true});
  await cell.getByRole('button', {name: 'Use slider options object', exact: true}).click();
  await expect(cell.getByRole('textbox', {name: 'Source of cell multiplier', exact: true})).toContainText(
    "slider({min: 0, max: 3, value: 1, step: 0.1, label: 'Multiplier'})"
  );
  await expect(page.getByText('No type errors', {exact: true})).toBeVisible();
  await runCell(page, 'multiplier');
  const value = cell.getByRole('slider', {name: 'Multiplier', exact: true});
  await expect(value).toHaveValue('1');
  await value.focus();
  await page.keyboard.press('ArrowUp');
  await expect(value).toHaveValue('1.1');
});

test('exported Plot and Inputs elements explain the view without drawing, in edit and read mode', async ({
  page
}) => {
  await openNotebookText(
    page,
    'elements.typerion.md',
    HEADER +
      `
\`\`\`ts {#chart read="output"}
import * as Plot from "@observablehq/plot";
import * as Inputs from "@observablehq/inputs";
export const table = [{name: "A", amount: 3}, {name: "B", amount: 7}];
export const chart = Plot.plot({marks: [Plot.barY(table, {x: "name", y: "amount"})]});
export const multiplier = Inputs.range([1, 10], {value: 2, label: "Multiplier"});
export const fragment = document.createDocumentFragment();
fragment.append(document.createElement("button"));
const frame = document.createElement("iframe");
document.body.append(frame);
export const foreign = frame.contentDocument!.createElement("span");
frame.remove();
export const markup = "<svg>";
\`\`\`
`
  );
  await runCell(page, 'chart');
  const cell = page.getByRole('article', {name: 'Cell chart', exact: true});
  for (const name of ['chart', 'multiplier', 'fragment', 'foreign']) {
    await expect(cell.getByText(new RegExp(`view\\.append\\(${name}\\)`))).toBeVisible();
  }
  await expect(cell.getByText(/view\.append\(markup\)/)).toHaveCount(0);
  await expect(cell.locator('iframe')).toHaveCount(0);
  await choosePreview(page);
  const values = page.getByLabel('Values of cell chart', {exact: true}).filter({visible: true});
  for (const name of ['chart', 'multiplier', 'fragment', 'foreign']) {
    await expect(values).toContainText(`view.append(${name})`);
  }
  await expect(page.getByRole('listitem', {name: 'Cell chart', exact: true}).locator('iframe')).toHaveCount(
    0
  );
});

test('following the page-element hint adds a working HTML view and survives reopening', async ({
  page,
  isMobile
}) => {
  const source = [
    "import * as Plot from '@observablehq/plot';",
    "import * as Inputs from '@observablehq/inputs';",
    "export const rows = [{name: 'A', amount: 3}, {name: 'B', amount: 7}];",
    "export const chart = Plot.plot({marks: [Plot.barY(rows, {x: 'name', y: 'amount'})]});",
    "export const multiplier = Inputs.range([1, 10], {value: 2, label: 'Multiplier'});"
  ].join('\n');
  await openNotebookText(
    page,
    'follow-hint.typerion.md',
    `${HEADER}\n\`\`\`ts {#chart}\n${source}\n\`\`\`\n`
  );
  await runCell(page, 'chart');
  const cell = page.getByRole('article', {name: 'Cell chart', exact: true});
  const hint = await cell.getByText(/view\.append\(chart\)/).innerText();
  const importView = hint.match(/import \{view\} from '[^']+'/)?.[0];
  const appendChart = hint.match(/view\.append\(chart\)/)?.[0];
  const controlHint = await cell.getByText(/view\.append\(multiplier\)/).innerText();
  const appendControl = controlHint.match(/view\.append\(multiplier\)/)?.[0];
  if (importView === undefined || appendChart === undefined || appendControl === undefined) {
    throw new Error('The element hint must give the import and append calls to paste.');
  }
  await cell.getByRole('textbox', {name: 'Source of cell chart', exact: true}).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(`${importView}\n${source}\n${appendControl}\n${appendChart}`);
  await cell.getByRole('button', {name: 'Add HTML view', exact: true}).click();
  await page.getByRole('button', {name: 'Run cell chart', exact: true}).click();
  const view = page.frameLocator('iframe[title="View of cell chart"]');
  await expect(view.locator('svg')).toBeVisible();
  await expect(view.getByRole('spinbutton', {name: 'Multiplier', exact: true})).toBeVisible();
  await view.getByRole('spinbutton', {name: 'Multiplier', exact: true}).fill('3');
  await view.getByRole('spinbutton', {name: 'Multiplier', exact: true}).press('Tab');
  await expect(view.getByRole('slider')).toHaveValue('3');
  await expect(cell.getByRole('region', {name: 'Output of cell chart'})).toHaveAccessibleDescription('');
  const saved = readSavedStatus(page, {isMobile});
  if (isMobile) {
    await expect(saved).toBeAttached();
  } else {
    await expect(saved).toBeVisible();
  }
  await page.reload();
  await page.getByRole('button', {name: 'Run cell chart', exact: true}).click();
  await expect(view.locator('svg')).toBeVisible();
  await expect(view.getByRole('spinbutton', {name: 'Multiplier', exact: true})).toHaveValue('2');
  await choosePreview(page);
  await expect(view.locator('svg')).toBeVisible();
});

test('a TypeScript object, a Python dict and an R list open level by level, and stay open through a rerun', async ({
  page
}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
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

test("a recorded article shows its values when its runtime can't load", async ({page}) => {
  const errors = collectErrors(page);
  await page.route(/\/runtime\.html(?:\?|$)/, route => route.abort());
  await gotoHydrated(page, RECORDED_ARTICLE);
  // Read from the values themselves: a row left at rest is named by its empty opener until the tree
  // draws, so the row's label finds no text in between.
  // The tree draws hidden for a moment beside the resting rows it replaces, so only the visible one counts.
  const recorded = page.getByLabel('Values of cell lookups', {exact: true}).filter({visible: true});
  await expect(recorded).toContainText(/ringed[\s\S]*\["Jupiter", "Saturn"/);
  expect(errors).toEqual([]);
});

test("a recorded article's value rows hold their place as the page hydrates and the tree takes over", async ({
  page
}) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  // No runtime, so what's measured is the page hydrating and the tree taking over, and never a live
  // run.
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
  // Only the row in view: the tree's rows exist, hidden, for a moment before they replace the resting ones.
  const ringed = values.getByLabel(/^ringed = /).filter({visible: true});
  await expect(values.getByRole('listitem').first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  const before = await readPageBox(ringed);

  gate.resolve();
  await waitForHydration(page);
  await page.getByRole('region', {name: 'Output of cell lookups', exact: true}).scrollIntoViewIfNeeded();
  await expect(page.getByRole('treegrid', {name: 'Values of cell lookups', exact: true})).toBeVisible();

  expect(await readPageBox(ringed)).toEqual(before);
});

test('a recorded value opens before its runtime loads, and fills in where it stands once it runs', async ({
  page
}) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  const runtime = Promise.withResolvers<void>();
  await page.route(/\/runtime\.html(?:\?|$)/, async route => {
    await runtime.promise;
    await route.fallback();
  });
  await gotoHydrated(page, RECORDED_ARTICLE);
  await page.getByRole('listitem', {name: 'Cell lookups', exact: true}).scrollIntoViewIfNeeded();
  const values = page.getByRole('treegrid', {name: 'Values of cell lookups', exact: true});
  const ringed = values.getByRole('row', {name: /^ringed = /});
  await expect(ringed).toHaveAttribute('aria-expanded', 'false');
  await ringed.click();
  await expect(values.getByText('Opens once the notebook runs.')).toBeVisible();
  const before = await readPageBox(ringed);

  // The recorded mixed-language reader waits for control intent, not just runtime availability.
  await page
    .getByRole('group', {name: 'Kinds', exact: true})
    .getByRole('checkbox', {name: 'gas giant', exact: true})
    .evaluate(element => (element as HTMLElement).focus({preventScroll: true}));
  runtime.resolve();
  await expect(values.getByRole('row', {name: /^0/})).toContainText('"Jupiter"', {timeout: LANGUAGE_LOAD_MS});

  expect(await readPageBox(ringed)).toEqual(before);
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
    timeout: LANGUAGE_LOAD_MS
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
