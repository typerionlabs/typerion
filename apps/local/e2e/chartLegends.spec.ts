import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';

/*
 * Constants.
 */

const EDIT_PATH = /\/drafts\/[a-z2-7]+\/edit$/;

const CHART_LOAD_MS = 60_000;

const ROWS = ['Left A', 'Left B', 'Right C', 'Right A', 'Right D'] as const;

// Each view's legend lists only its own categories, colors the shared A differently, and hides D.
const NOTEBOOK_TEXT = `---
typerion: 1
title: Independent legends
---

\`\`\`ts {#chart}
import {chart} from 'typerion:view';
export const rows = [
  {name: 'Left A', view: 'Left', group: 'A', x: 1, y: 1},
  {name: 'Left B', view: 'Left', group: 'B', x: 2, y: 2},
  {name: 'Right C', view: 'Right', group: 'C', x: 1, y: 3},
  {name: 'Right A', view: 'Right', group: 'A', x: 2, y: 1},
  {name: 'Right D', view: 'Right', group: 'D', x: 3, y: 2}
];
function view(name: string, domain: string[], range: string[], shown: string[]) {
  return {
    width: 150,
    height: 140,
    data: {values: rows.filter(row => row.view === name)},
    mark: {type: 'point', filled: true, size: 100},
    encoding: {
      x: {field: 'x', type: 'quantitative'},
      y: {field: 'y', type: 'quantitative'},
      color: {
        field: 'group',
        type: 'nominal',
        scale: {domain, range},
        legend: {values: shown, labelExpr: "'" + name + ": ' + datum.value"}
      }
    }
  };
}
export const chosen = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  hconcat: [
    view('Left', ['A', 'B'], ['red', 'blue'], ['A', 'B']),
    view('Right', ['C', 'A', 'D'], ['green', 'orange', 'purple'], ['C', 'A'])
  ],
  resolve: {scale: {color: 'independent'}}
}, {pick: 'color', label: 'Group'});
\`\`\`

\`\`\`ts {#readout}
import {rows, chosen} from 'cell:chart';
import {table} from 'typerion:view';
table(rows.filter(row => chosen.get().contains(row.group)).map(row => ({name: row.name})));
\`\`\`
`;

/*
 * Tests.
 */

test('a category in either of two independent legends is picked by value in both views', async ({
  page
}, testInfo) => {
  const isPhone = testInfo.project.use.isMobile === true;
  await openPreview(page);
  await expectPicked(page, [], ROWS);

  await pickLegend(page, 'Left: A', 'replace');
  await expectPicked(page, ['A'], ['Left A', 'Right A']);

  // A finger has no Shift, so a tap on the other view's category replaces the pick.
  if (isPhone) {
    await pickLegend(page, 'Right: C', 'replace');
    await expectPicked(page, ['C'], ['Right C']);
  } else {
    await pickLegend(page, 'Right: C', 'add');
    await expectPicked(page, ['A', 'C'], ['Left A', 'Right C', 'Right A']);
  }
  await pickLegend(page, 'Right: A', 'replace');
  await expectPicked(page, ['A'], ['Left A', 'Right A']);
  await expect(
    page
      .getByRole('group', {name: 'Group', exact: true})
      .getByRole('checkbox')
      .locator('xpath=ancestor::label')
  ).toHaveText(['A', 'B', 'C', 'D']);
});

/*
 * Helpers.
 */

/** @sideEffect Opens the notebook as a draft, runs both cells, and switches to Preview. */
async function openPreview(page: Page): Promise<void> {
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({
      name: 'legends.typerion.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(NOTEBOOK_TEXT)
    });
  await expect(page).toHaveURL(EDIT_PATH);
  await page.getByRole('button', {name: 'Run cell chart', exact: true}).click();
  await expect(page.getByRole('group', {name: 'Group', exact: true})).toBeVisible({timeout: CHART_LOAD_MS});
  await page.getByRole('button', {name: 'Run cell readout', exact: true}).click();
  await page.getByRole('radio', {name: 'Preview', exact: true}).check({force: true});
}

/**
 * Vega's legend text leaves pointer input to the chart's SVG.
 * @sideEffect Picks on the chart.
 */
async function pickLegend(page: Page, label: string, mode: 'add' | 'replace'): Promise<void> {
  const frame = page.frameLocator('iframe[title="Figure of cell chart"]');
  const entry = frame.locator('.role-legend-label > *', {hasText: label});
  // A fresh frame draws its chart before the page gives it room, so the press waits until a reader
  // could see the entry, on a chart that says it takes picks.
  await expect(frame.locator('[data-picking]')).toBeAttached();
  await expect(entry).toBeInViewport({ratio: 1});
  const modifiers = mode === 'add' ? (['Shift'] as const) : [];
  if (test.info().project.use.isMobile === true) {
    await entry.tap({force: true, modifiers: [...modifiers]});
    return;
  }
  const svg = frame.locator('[data-display] > svg');
  const entryBox = await entry.boundingBox();
  const svgBox = await svg.boundingBox();
  if (entryBox === null || svgBox === null) {
    throw new Error('The legend entry or its SVG has no bounds.');
  }
  await svg.click({
    position: {
      x: entryBox.x + entryBox.width / 2 - svgBox.x,
      y: entryBox.y + entryBox.height / 2 - svgBox.y
    },
    modifiers: [...modifiers]
  });
}

async function expectPicked(page: Page, pills: readonly string[], rows: readonly string[]): Promise<void> {
  const readout = page.getByRole('table').filter({hasText: 'name'});
  await expect(readout.getByRole('cell')).toHaveText([...rows]);
  const checked = page
    .getByRole('group', {name: 'Group', exact: true})
    .getByRole('checkbox', {checked: true})
    .locator('xpath=ancestor::label');
  await expect(checked).toHaveText([...pills]);
}
