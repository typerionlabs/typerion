/*
 * A table's pager holds still as the reader pages, on a desktop and on a phone, where the footer
 * wraps: each footer text keeps the width of its widest value, so Next stays under the pointer or
 * thumb that just pressed it.
 */

import {readdirSync, readFileSync} from 'node:fs';

import type {Locator, Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** A draft runs as it opens, and its first run builds its tables. */
const FIRST_RUN_MS = 60_000;

const PAGE_TURN_MS = 30_000;

/** How many times the reader presses Next. */
const PAGES_TURNED = 5;

/** How far Next may move, a rounding of layout rather than a shift a reader would chase. */
const STILL_PX = 0.5;

const NARROW_WIDTH = 320;
const PHONE_WIDTH = 390;
const VIEWPORT_HEIGHT = 844;
const RECORDS = new URL('../../../packages/library/src/records/', import.meta.url);
const RECORD_SUFFIX = '.record.json';

/**
 * A year of days, and 100,000 days from 2000-01-01 whose visits reach three digits and whose page
 * count reaches five digits, each a table of its own cell.
 */
const NOTEBOOK_TEXT = `---
typerion: 1
title: 'Visits'
summary: ''
---

\`\`\`ts {#year}
import {table} from 'typerion:view';

const days = Array.from({length: 365}, (_, day) => ({
  day: new Date(Date.UTC(2025, 0, 1 + day)).toISOString().slice(0, 10),
  visits: (day * 37) % 500
}));
table(days);
\`\`\`

\`\`\`ts {#history}
import {table} from 'typerion:view';

const days = Array.from({length: 100_000}, (_, day) => ({
  day: new Date(Date.UTC(2000, 0, 1 + day)).toISOString().slice(0, 10),
  visits: (day * 37) % 500
}));
table(days);
\`\`\`
`;

/*
 * Tests.
 */

for (const [cellName, rows, pages] of [
  ['year', '365', '37'],
  ['history', '100,000', '10,000']
] as const) {
  test(`a table of ${rows} rows keeps Next in place as it pages`, async ({page}) => {
    test.setTimeout(FIRST_RUN_MS + PAGES_TURNED * PAGE_TURN_MS);
    await openVisits(page);
    const output = page.getByRole('region', {name: `Output of cell ${cellName}`});
    await expect(output.getByRole('button', {name: 'Next page'})).toBeEnabled({timeout: FIRST_RUN_MS});
    await expect(output).toContainText(`Page 1 of ${pages}`);

    await expectNextHoldsStill(output);
  });
}

for (const {article, tableCount} of listTableArticles()) {
  test(`${article}'s tables keep their controls aligned without horizontal page scroll`, async ({page}) => {
    await page.setViewportSize({width: NARROW_WIDTH, height: VIEWPORT_HEIGHT});
    await gotoHydrated(page, `/${article}`);
    const tables = page.getByRole('table');
    await expect(tables).toHaveCount(tableCount);
    for (const table of await tables.all()) {
      await table.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(NARROW_WIDTH);
    }
    await page.setViewportSize({width: PHONE_WIDTH, height: VIEWPORT_HEIGHT});
    for (const group of await page.getByRole('group', {name: /^Table of cell /}).all()) {
      const search = group.getByRole('searchbox');
      if ((await search.count()) === 0) {
        continue;
      }
      const scroller = group.getByRole('table').locator('..');
      expect((await search.boundingBox())!.width).toBe((await scroller.boundingBox())!.width);
    }
  });
}

/*
 * Helpers.
 */

/** @sideEffect Reads records so each published table exercises narrow layouts. */
function listTableArticles(): readonly {article: string; tableCount: number}[] {
  return readdirSync(RECORDS, {recursive: true, encoding: 'utf8'})
    .filter(path => path.endsWith(RECORD_SUFFIX))
    .map(path => {
      const record = JSON.parse(readFileSync(new URL(path, RECORDS), 'utf8')) as {
        cells: readonly (readonly [string, {display?: {kind: string}}])[];
      };
      const tableCount = record.cells.filter(([, cell]) => cell.display?.kind === 'table').length;
      return {article: path.slice(0, -RECORD_SUFFIX.length), tableCount};
    })
    .filter(({tableCount}) => tableCount > 0)
    .toSorted((left, right) => left.article.localeCompare(right.article));
}

/** @sideEffect Opens the visits notebook as a draft, which runs as it opens. */
async function openVisits(page: Page): Promise<void> {
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({
      name: 'visits.typerion.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(NOTEBOOK_TEXT)
    });
}

/** Presses Next a few times, as a reader paging on would, and expects it never to move. */
async function expectNextHoldsStill(output: Locator): Promise<void> {
  const next = output.getByRole('button', {name: 'Next page'});
  await next.scrollIntoViewIfNeeded();
  const boxes = [await readBox(next)];
  for (let turned = 1; turned <= PAGES_TURNED; turned += 1) {
    if (test.info().project.use.hasTouch === true) {
      await next.tap();
    } else {
      await next.click();
    }
    await expect(output).toContainText(`Page ${turned + 1} of`, {timeout: PAGE_TURN_MS});
    boxes.push(await readBox(next));
  }
  for (const side of ['x', 'y', 'width', 'height'] as const) {
    const values = boxes.map(box => box[side]);
    expect(Math.max(...values) - Math.min(...values), side).toBeLessThanOrEqual(STILL_PX);
  }
}

async function readBox(locator: Locator): Promise<{x: number; y: number; width: number; height: number}> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('Next has no box.');
  }
  return box;
}
