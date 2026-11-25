/*
 * A table's pager holds still as the reader pages, on a desktop and on a phone, where the footer
 * wraps: each footer text keeps the width of its widest value, so Next stays under the pointer or
 * thumb that just pressed it.
 */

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

/*
 * Helpers.
 */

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
