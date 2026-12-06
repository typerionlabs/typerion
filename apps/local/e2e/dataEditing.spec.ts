import {choosePreview, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const ROW_COUNT = 365;
/** The cell border and grid padding are the only width outside the editable surface. */
const MAX_GRID_INSET_PX = 32;
const MAX_DRAWN_ROWS = 60;
const NOTEBOOK = `---
typerion: 1
title: Data editing
---

\`\`\`csv {#days key=day types=high:number}
day,high
${Array.from({length: ROW_COUNT}, (_, index) => `day${index + 1},${index}`).join('\n')}
\`\`\`

\`\`\`csv {#empty}
name,count
\`\`\`
`;

/*
 * Tests.
 */

test('data editing keeps one full-width grid, reaches the last row and preserves the reader table', async ({
  page
}) => {
  await openNotebookText(page, 'data.typerion.md', NOTEBOOK);
  const cell = page.getByRole('article', {name: 'Cell days', exact: true});
  const grid = cell.getByRole('grid', {name: 'Data of cell days'});
  await expect(grid).toHaveAttribute('aria-rowcount', String(ROW_COUNT + 1));
  await expect(cell.getByRole('region', {name: 'Output of cell days'})).toHaveCount(0);
  expect(
    await grid.evaluate(element => {
      const surface = element.parentElement!.parentElement!;
      return (
        element.closest('article')!.getBoundingClientRect().width - surface.getBoundingClientRect().width
      );
    })
  ).toBeLessThanOrEqual(MAX_GRID_INSET_PX);
  const viewport = grid.locator('..');
  const initialHeight = (await viewport.boundingBox())!.height;
  await grid.locator('[data-row="0"][data-column="0"]').click();
  await page.keyboard.press('ControlOrMeta+End');
  const last = grid.locator(`[data-row="${ROW_COUNT - 1}"][data-column="1"]`);
  await expect(last).toBeFocused();
  await page.keyboard.press('Enter');
  await cell.getByRole('textbox', {name: 'Value', exact: true}).fill('999');
  await page.keyboard.press('Enter');
  await expect(last).toHaveText('999');
  expect(await grid.getByRole('row').count()).toBeLessThan(MAX_DRAWN_ROWS);
  expect((await viewport.boundingBox())!.height).toBe(initialHeight);
  const empty = page.getByRole('article', {name: 'Cell empty', exact: true});
  await expect(empty.getByRole('grid')).toHaveAttribute('aria-rowcount', '1');
  await expect(empty.getByRole('region', {name: 'Output of cell empty'})).toHaveCount(0);

  const runAll = page.getByRole('button', {name: 'Run all', exact: true});
  if (await runAll.isVisible()) {
    await runAll.click();
  } else {
    await page.getByRole('button', {name: 'More actions', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Run all', exact: true}).click();
  }
  await expect(cell.locator('header > [role="status"]')).toHaveAttribute('title', /^Ran in/);
  await expect(cell.getByRole('region', {name: 'Output of cell days'})).toHaveCount(0);
  expect((await viewport.boundingBox())!.height).toBe(initialHeight);
  await choosePreview(page);
  await expect(page.getByRole('grid', {name: 'Data of cell days'})).toHaveCount(0);
  const output = page.getByRole('region', {name: 'Output of cell days'});
  await expect(output.getByRole('table')).toBeVisible();
  await expect(output).toContainText('365');
});

test('an invalid data field remains editable and its diagnostic reveals the field without an output pane', async ({
  page
}) => {
  await openNotebookText(
    page,
    'invalid.typerion.md',
    '---\ntyperion: 1\ntitle: Invalid data\n---\n\n```csv {#invalid types=count:number}\nname,count\nmilo,oops\n```\n'
  );
  const cell = page.getByRole('article', {name: 'Cell invalid', exact: true});
  await cell.getByRole('button', {name: /Reveal.*oops.*number/}).click();
  await expect(cell.getByRole('gridcell', {name: 'oops', exact: true})).toBeFocused();
  await expect(cell.getByRole('region', {name: 'Output of cell invalid'})).toHaveCount(0);
  await page.keyboard.press('Enter');
  await cell.getByRole('textbox', {name: 'Value', exact: true}).fill('2');
  await page.keyboard.press('Enter');
  await expect(cell.getByRole('button', {name: /Reveal.*oops.*number/})).toHaveCount(0);
});
