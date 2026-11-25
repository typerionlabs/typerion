import type {Page} from '@playwright/test';

import {choosePreview, gotoHydrated, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const EDIT_PATH = /\/drafts\/[a-z2-7]+\/edit$/;

const CHART_LOAD_MS = 60_000;

const ROWS = ['Left A', 'Left B', 'Right C', 'Right A', 'Right D'] as const;
const PHONE = {width: 390, height: 844};
const WIDE = {width: 1280, height: 900};

const RESPONSIVE_NOTEBOOK = `---
typerion: 1
title: Responsive legend
---

\`\`\`ts {#chart}
import {chart} from 'typerion:view';
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{year: 2024, total: 2, method: 'Transit'}, {year: 2025, total: 3, method: 'Imaging'}]},
  mark: 'point',
  encoding: {
    x: {field: 'year', type: 'ordinal', title: 'Year'},
    y: {field: 'total', type: 'quantitative'},
    color: {field: 'method', type: 'nominal', title: 'Method'}
  }
});
\`\`\`
`;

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

test('a Vega legend moves under a phone chart and back beside a wide chart without overflow', async ({
  page
}) => {
  await page.setViewportSize(PHONE);
  await openNotebookText(page, 'responsive-legend.typerion.md', RESPONSIVE_NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell chart', exact: true}).click();
  await choosePreview(page);
  const chart = page.frameLocator('iframe[title="Figure of cell chart"]');
  const legend = chart.getByText('Method', {exact: true});
  const axis = chart.getByText('Year', {exact: true});
  await expect(legend).toBeVisible({timeout: CHART_LOAD_MS});
  const readSide = async (): Promise<string> => {
    const legendBox = await legend.boundingBox();
    const axisBox = await axis.boundingBox();
    // A redraw replaces both for a moment, which the poll waits out.
    if (legendBox === null || axisBox === null) {
      return 'redrawing';
    }
    return legendBox.y > axisBox.y ? 'under' : 'beside';
  };
  await expect.poll(readSide).toBe('under');
  await expect
    .poll(() => chart.locator('body').evaluate(body => body.scrollWidth <= body.clientWidth))
    .toBe(true);
  await page.setViewportSize(WIDE);
  await expect.poll(readSide).toBe('beside');
});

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
  await choosePreview(page);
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
