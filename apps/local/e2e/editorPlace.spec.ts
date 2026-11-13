import {expect, test} from '@playwright/test';

import {choosePreview, openNotebookText, waitForHydration} from './page.fixture.ts';

/*
 * Constants.
 */

const CELL_COUNT = 48;
const DEEP_CELL = 32;
const PHONE_WIDTH = 320;
const DESKTOP_WIDTH = 1280;
const VIEWPORT_HEIGHT = 900;
const VISIBLE_OFFSET = -40;
const OFFSET_TOLERANCE_PX = 1;
const TARGET_ID = `cell-section-${DEEP_CELL}`;
const NOTEBOOK = `---
typerion: 1
title: A long notebook
summary: A reload remembers the cell, not the document's old height.
---

${Array.from(
  {length: CELL_COUNT},
  (_, index) => `<!-- cell section-${index} -->
## Section ${index}

This section has its own place in a long notebook.

A reload keeps the same logical cell even before the editors finish mounting.
`
).join('\n')}`;

/*
 * Tests.
 */

test('a deep reload returns to the same partially visible cell in Edit and Preview', async ({
  page,
  isMobile
}) => {
  await page.setViewportSize({width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH, height: VIEWPORT_HEIGHT});
  // Native history restoration would hide a missing application restore on an unchanged document.
  await page.addInitScript(() => {
    history.scrollRestoration = 'manual';
  });
  await openNotebookText(page, 'long-notebook.typerion.md', NOTEBOOK);
  const target = page.locator(`#${TARGET_ID}`);

  for (const mode of ['Edit', 'Preview'] as const) {
    if (mode === 'Preview') {
      await choosePreview(page);
    }
    await expect(target).toContainText(`Section ${DEEP_CELL}`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const before = await target.evaluate((cell, offset) => {
      window.scrollTo({top: window.scrollY + cell.getBoundingClientRect().top - offset, behavior: 'instant'});
      return cell.getBoundingClientRect().top;
    }, VISIBLE_OFFSET);
    expect(before).toBeLessThan(0);
    await expect(target).toBeInViewport();

    await page.reload();
    await waitForHydration(page);
    await expect(target).toContainText(`Section ${DEEP_CELL}`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect
      .poll(async () => Math.abs((await target.evaluate(cell => cell.getBoundingClientRect().top)) - before))
      .toBeLessThanOrEqual(OFFSET_TOLERANCE_PX);
    const after = await target.evaluate(cell => cell.getBoundingClientRect().top);
    await test.info().attach(`${mode}-place`, {
      body: JSON.stringify({target: TARGET_ID, before, after, width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH}),
      contentType: 'application/json'
    });
    await page.screenshot({path: test.info().outputPath(`${mode}-restored-place.png`)});
  }
});
