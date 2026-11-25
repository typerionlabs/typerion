import type {Locator} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const FIRST_RUN_MS = 60_000;
const QUERY_MS = 30_000;
const EDGE_TOLERANCE_PX = 2;
const PHONE_WIDTH_PX = 320;
const PHONE_HEIGHT_PX = 844;
const MIN_SCROLL_PX = 20;
const FLOW_TIMEOUT_MS = 180_000;

const NOTEBOOK_TEXT = `---
typerion: 1
title: Column options
summary: ''
---

\`\`\`ts {#trees}
import {table} from 'typerion:view';
table([
  {name: 'Dogwood', region: 'North', score: 40, description: 'White flowers in the spring', habitat: 'Woodland edge and forest'},
  {name: 'Cedar', region: 'South', score: 10, description: 'Evergreen aromatic foliage', habitat: 'Sunny slopes and open forest'},
  {name: 'Birch', region: 'North', score: 30, description: 'Pale bark and delicate leaves', habitat: 'Cool valleys and stream banks'},
  {name: 'Aspen', region: 'West', score: 20, description: 'Leaves tremble in the breeze', habitat: 'Mountain meadows and clearings'}
]);
\`\`\`
`;

/*
 * Tests.
 */

test('column options change real table results and keep frozen values aligned', async ({page}, testInfo) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  if (testInfo.project.use.isMobile === true) {
    await page.setViewportSize({width: PHONE_WIDTH_PX, height: PHONE_HEIGHT_PX});
  }
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({
      name: 'column-options.typerion.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(NOTEBOOK_TEXT)
    });
  const output = page.getByRole('region', {name: 'Output of cell trees'});
  const table = output.getByRole('table');
  await expect(table.getByRole('cell', {name: 'Dogwood', exact: true})).toBeVisible({timeout: FIRST_RUN_MS});

  await press(output.getByRole('button', {name: 'name', exact: true}));
  await expectNames(table, ['Aspen', 'Birch', 'Cedar', 'Dogwood']);
  await expect(table.getByRole('columnheader', {name: 'name', exact: true})).toHaveAttribute(
    'aria-sort',
    'ascending'
  );
  await press(output.getByRole('button', {name: 'name', exact: true}));
  await expectNames(table, ['Dogwood', 'Cedar', 'Birch', 'Aspen']);
  await expect(table.getByRole('columnheader', {name: 'name', exact: true})).toHaveAttribute(
    'aria-sort',
    'descending'
  );

  const regionPanel = await openPanel(output, 'region');
  await regionPanel.getByLabel('Contains').fill('North');
  await expectNames(table, ['Dogwood', 'Birch']);
  await press(regionPanel.getByRole('button', {name: 'Done'}));
  await press(output.getByRole('button', {name: 'Remove the filter on region'}));
  await expectNames(table, ['Dogwood', 'Cedar', 'Birch', 'Aspen']);

  const scorePanel = await openPanel(output, 'score');
  const from = scorePanel.getByLabel('From');
  const to = scorePanel.getByLabel('to', {exact: true});
  const viewportWidth = await page.evaluate(() => document.documentElement.clientWidth);
  for (const input of [from, to]) {
    const box = await readBox(input);
    const panelBox = await readBox(scorePanel);
    expect(box.x).toBeGreaterThanOrEqual(panelBox.x);
    expect(box.x + box.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
    expect(box.y).toBeGreaterThanOrEqual(panelBox.y);
    expect(box.y + box.height).toBeLessThanOrEqual(panelBox.y + panelBox.height);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth);
  }
  await page.screenshot({path: testInfo.outputPath('columns-range.png'), fullPage: true});
  await from.fill('20');
  await to.fill('35');
  await to.press('Escape');
  await expectNames(table, ['Birch', 'Aspen']);
  await expect(scorePanel).toBeHidden();
  await expect(output.getByRole('button', {name: 'Options for column score'})).toBeFocused();
  await press(output.getByRole('button', {name: 'Remove the filter on score'}));
  await expectNames(table, ['Dogwood', 'Cedar', 'Birch', 'Aspen']);

  const hidePanel = await openPanel(output, 'region');
  await press(hidePanel.getByRole('button', {name: 'Hide'}));
  await expect(table.getByRole('columnheader', {name: 'region', exact: true})).toHaveCount(0);
  await expect(output).toContainText('1 column hidden');
  await press(output.getByRole('button', {name: 'Show all'}));
  await expect(table.getByRole('columnheader', {name: 'region', exact: true})).toBeVisible();

  const regionOptions = output.getByRole('button', {name: 'Options for column region', exact: true});
  const freezePanel = await openPanel(output, 'region');
  const freeze = freezePanel.getByRole('button', {name: 'Freeze'});
  await press(freeze);
  await expect(freeze).toHaveAttribute('aria-pressed', 'true');
  await expect(freeze).toBeFocused();
  await freeze.press('Escape');
  await expect(freezePanel).toBeHidden();
  await expect(regionOptions).toBeFocused();

  const scroll = table.locator('xpath=..');
  const frozenHeader = table.getByRole('columnheader', {name: 'region', exact: true});
  const row = table.locator('tbody tr').first();
  const frozenCell = row.getByRole('cell', {name: 'North', exact: true});
  await expect
    .poll(() => scroll.evaluate(element => element.scrollWidth - element.clientWidth))
    .toBeGreaterThan(MIN_SCROLL_PX);
  const before = await readBox(frozenHeader);
  await scroll.evaluate(element => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect.poll(() => scroll.evaluate(element => element.scrollLeft)).toBeGreaterThan(MIN_SCROLL_PX);
  const after = await readBox(frozenHeader);
  const cellBox = await readBox(frozenCell);
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  expect(Math.abs(cellBox.x - after.x)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  await expect(row.getByRole('cell', {name: 'Woodland edge and forest'})).toBeVisible();
  await expect(table.getByRole('columnheader', {name: 'habitat', exact: true})).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    )
    .toBeLessThanOrEqual(0);
  await page.screenshot({path: testInfo.outputPath('columns-frozen.png'), fullPage: true});

  await scroll.evaluate(element => {
    element.scrollLeft = 0;
  });
  const unfreezePanel = await openPanel(output, 'region');
  const unfreeze = unfreezePanel.getByRole('button', {name: 'Freeze'});
  await press(unfreeze);
  await expect(unfreeze).toHaveAttribute('aria-pressed', 'false');
  await unfreeze.press('Escape');
  await expect(unfreezePanel).toBeHidden();
  await expect(regionOptions).toBeFocused();
  const freeBefore = await readBox(frozenHeader);
  await scroll.evaluate(element => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect.poll(() => scroll.evaluate(element => element.scrollLeft)).toBeGreaterThan(MIN_SCROLL_PX);
  const freeAfter = await readBox(frozenHeader);
  expect(freeBefore.x - freeAfter.x).toBeGreaterThan(MIN_SCROLL_PX);
});

/*
 * Helpers.
 */

/** @sideEffect Opens a column's options. */
async function openPanel(output: Locator, column: string): Promise<Locator> {
  await press(output.getByRole('button', {name: `Options for column ${column}`, exact: true}));
  const panel = output.getByRole('group', {name: `Column ${column}`, exact: true});
  await expect(panel).toBeVisible();
  return panel;
}

async function expectNames(table: Locator, names: readonly string[]): Promise<void> {
  await expect(table.locator('tbody tr').locator('td:first-child')).toHaveText([...names], {
    timeout: QUERY_MS
  });
}

async function readBox(locator: Locator): Promise<{x: number; y: number; width: number; height: number}> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('The table control has no box.');
  }
  return box;
}

/** @sideEffect Taps on a touch screen and clicks elsewhere. */
async function press(target: Locator): Promise<void> {
  if (test.info().project.use.hasTouch === true) {
    await target.tap();
    return;
  }
  await target.click();
}
