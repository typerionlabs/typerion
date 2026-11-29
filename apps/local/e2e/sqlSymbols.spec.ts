import type {Page} from '@playwright/test';

import {openNotebookText, waitForRuntimeIdle} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** Long enough for the checker, and DuckDB on a first run, to load and answer. */
const DUCKDB_READY_MS = 120_000;

/** A TypeScript cell's rows and a query of them. */
const NOTEBOOK = `---
typerion: 1
title: Distances
summary: A TypeScript table read and renamed from SQL.
---

\`\`\`ts {#planets}
export const distances = [
  {planet: 'Mars', au: 1.52},
  {planet: 'Jupiter', au: 5.2}
];
\`\`\`

\`\`\`sql {#farthest}
select planet, au from cell.planets.distances order by au desc
\`\`\`
`;

/** A query whose columns its file doesn't record yet, and a query of its result. */
const COLUMNS_NOTEBOOK = `---
typerion: 1
title: Farthest
summary: A query's columns, found by its run.
---

\`\`\`ts {#planets}
export const distances = [
  {planet: 'Mars', au: 1.52},
  {planet: 'Jupiter', au: 5.2}
];
\`\`\`

\`\`\`sql {#farthest}
select planet, au from cell.planets.distances order by au desc
\`\`\`

\`\`\`sql {#first}
select planet from cell.farthest
\`\`\`
`;

/*
 * Tests.
 */

test("a query's TypeScript table shows its type, goes to its cell, and renames in both and still runs", async ({
  page
}) => {
  test.setTimeout(DUCKDB_READY_MS * 2);
  await openNotebookText(page, 'distances.typerion.md', NOTEBOOK);
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible({
    timeout: DUCKDB_READY_MS
  });
  const hover = page.locator('.cm-tooltip-hover');

  // A TypeScript cell's rows are described by the checker's type for them.
  await hoverWord(page, 'farthest', 'distances');
  await expect(hover).toContainText('A table from TypeScript cell planets.');
  await expect(hover).toContainText('au: number');

  await page.mouse.move(5, 5);
  await clickWord(page, 'farthest', 'distances');
  await page.keyboard.press('F12');
  await expect(sourceOf(page, 'planets')).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('distances');

  await clickWord(page, 'farthest', 'distances');
  await page.keyboard.press('F2');
  const field = page.getByRole('textbox', {name: 'Rename distances to'});
  await expect(field).toBeFocused();
  await field.fill('gaps');
  await field.press('Enter');
  await expect(sourceOf(page, 'planets')).toContainText('export const gaps');
  await expect(sourceOf(page, 'farthest')).toContainText('from cell.planets.gaps order by');
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible({
    timeout: DUCKDB_READY_MS
  });

  // The renamed query still runs.
  await page.getByRole('button', {name: 'Run cell farthest', exact: true}).click();
  await expect(page.getByRole('cell', {name: 'Jupiter', exact: true}).first()).toBeVisible({
    timeout: DUCKDB_READY_MS
  });
});

test("a query's run records its columns, which its reader's hover and completion then name", async ({
  page
}) => {
  test.setTimeout(DUCKDB_READY_MS * 2);
  // Keep the pre-run hover observable even when automatic execution beats the pointer.
  const sql = Promise.withResolvers<void>();
  await page.route('**/duckdb-eh.wasm', async route => {
    await sql.promise;
    await route.fallback();
  });
  await openNotebookText(page, 'farthest.typerion.md', COLUMNS_NOTEBOOK);
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible({
    timeout: DUCKDB_READY_MS
  });
  const hover = page.locator('.cm-tooltip-hover');
  await hoverWord(page, 'first', 'farthest');
  await expect(hover).toContainText('Its columns aren’t known yet.');

  sql.resolve();
  await page.getByRole('button', {name: 'Run cell farthest', exact: true}).click();
  await expect(page.getByRole('cell', {name: 'Jupiter', exact: true}).first()).toBeVisible({
    timeout: DUCKDB_READY_MS
  });
  await waitForRuntimeIdle(page);
  await page.mouse.move(5, 5);
  await expect(hover).toHaveCount(0);
  await hoverWord(page, 'first', 'farthest');
  await expect(hover).toContainText('Columns: planet text, au number.');

  await page.mouse.move(5, 5);
  await clickWord(page, 'first', 'farthest');
  await page.keyboard.press('End');
  await page.keyboard.type('\nwhere a');
  await expect(
    page.locator('.cm-tooltip-autocomplete .cm-completionLabel').getByText('au', {exact: true})
  ).toBeVisible();
});

/*
 * Helpers.
 */

function sourceOf(page: Page, cellName: string) {
  return page.locator(`.cm-content[aria-label="Source of cell ${cellName}"]`);
}

/** The middle of `word`'s first appearance in the cell's code, which CodeMirror may split into spans. */
async function pointOf(page: Page, cellName: string, word: string): Promise<{x: number; y: number}> {
  await expect(sourceOf(page, cellName)).toContainText(word);
  // Outputs above may have pushed the cell below the fold, where the pointer can't reach.
  await sourceOf(page, cellName).scrollIntoViewIfNeeded();
  return sourceOf(page, cellName).evaluate((content, wanted) => {
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const index = (node.textContent ?? '').indexOf(wanted);
      if (index !== -1) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + wanted.length);
        const box = range.getBoundingClientRect();
        return {x: box.left + box.width / 2, y: box.top + box.height / 2};
      }
    }
    throw new Error(`No ${wanted} in the cell's code.`);
  }, word);
}

/** @sideEffect Rests the pointer on `word` in the cell's code. */
async function hoverWord(page: Page, cellName: string, word: string): Promise<void> {
  const point = await pointOf(page, cellName, word);
  await page.mouse.move(point.x, point.y);
}

/** @sideEffect Puts the cursor inside `word` in the cell's code. */
async function clickWord(page: Page, cellName: string, word: string): Promise<void> {
  const point = await pointOf(page, cellName, word);
  await page.mouse.click(point.x, point.y);
}
