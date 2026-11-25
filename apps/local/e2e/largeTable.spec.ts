import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const PASTED_ROWS = 5000;
/** The most a key's move may take on a table of thousands of rows, in milliseconds. */
const MOVE_BUDGET_MS = 150;
/** A grid that draws only the rows in view holds far fewer than it has. */
const MAX_RENDERED_ROWS = 60;
const CHECK_MS = 60_000;
const NOTEBOOK = `---
typerion: 1
title: Stars
---

\`\`\`csv {#stars key=name types="kelvin:number"}
name,kelvin
Betelgeuse,3600
Rigel,12100
\`\`\`

\`\`\`ts {#hot}
import {byKey} from 'cell:stars';

export const hot = byKey.Rigel.kelvin;
\`\`\`
`;

/*
 * Tests.
 */

// Virtual row counts catch excess work, but only latency catches a key blocked by that work.
test(
  'a table of 5,000 pasted rows draws only the rows in view and moves within budget',
  {tag: '@timing'},
  async ({page}) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await openNotebookText(page, 'stars.typerion.md', NOTEBOOK);
    const grid = page.getByRole('grid', {name: 'Data of cell stars'});
    await grid.locator('[data-row="0"][data-column="0"]').click();
    const rows = Array.from({length: PASTED_ROWS}, (_, index) => `star${index}\t${1000 + index}`).join('\n');
    await grid.evaluate((element, text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      element.ownerDocument.activeElement?.dispatchEvent(
        new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})
      );
    }, rows);
    await expect(grid).toHaveAttribute('aria-rowcount', String(PASTED_ROWS + 1));
    expect(await grid.getByRole('row').count()).toBeLessThan(MAX_RENDERED_ROWS);

    // A move to the last row draws and focuses it without waiting on the check.
    const last = grid.locator(`[data-row="${PASTED_ROWS - 1}"][data-column="1"]`);
    const started = Date.now();
    await page.keyboard.press('ControlOrMeta+End');
    await expect(last).toBeFocused();
    expect(Date.now() - started).toBeLessThan(MOVE_BUDGET_MS * 4);
    expect(await grid.getByRole('row').count()).toBeLessThan(MAX_RENDERED_ROWS);

    // The key is read from every row, so the reader's `Rigel` is now an error, which the check finds.
    await expect(page.getByRole('article', {name: 'Cell hot', exact: true})).toContainText(
      "Property 'Rigel' does not exist",
      {timeout: CHECK_MS}
    );
    const moveStart = await page.evaluate(() => performance.now());
    await page.keyboard.press('ArrowUp');
    const moveMs = await page.evaluate(
      start =>
        new Promise<number>(resolve => requestAnimationFrame(() => resolve(performance.now() - start))),
      moveStart
    );
    expect(moveMs).toBeLessThan(MOVE_BUDGET_MS);
    await expect(grid.locator(`[data-row="${PASTED_ROWS - 2}"][data-column="1"]`)).toBeFocused();
    expect(errors).toEqual([]);
  }
);
