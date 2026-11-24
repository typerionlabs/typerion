import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {choosePreview, gotoHydrated} from './page.fixture.ts';

/*
 * Constants.
 */

const PHONE_WIDTH = 320;
const VIEWPORT_HEIGHT = 900;
const DESKTOP_WIDTH = 1280;
const EDGE_TOLERANCE_PX = 1;
const PARAGRAPH_COUNT = 24;
const PROSE = Array.from(
  {length: PARAGRAPH_COUNT},
  (_, index) => `Paragraph ${index + 1}. A notebook continues below the page bar.`
).join('\n\n');
const NOTEBOOK = `---
typerion: 1
title: Cell links
summary: Links keep their destination below the page bar.
---

<!-- cell opening -->
[Go to code](#cell-target-code) and [Go to prose](#cell-target-text).

<!-- cell before -->
${PROSE}

\`\`\`ts {#target-code read="code output"}
export const answer = 42;
\`\`\`

<!-- cell between -->
${PROSE}

<!-- cell target-text -->
## Destination prose

This is the linked text cell.

<!-- cell after -->
${PROSE}
`;

/*
 * Tests.
 */

test('authored cell links and a reopened fragment clear the page bar in Edit and Preview', async ({
  page,
  isMobile
}) => {
  await page.setViewportSize({width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH, height: VIEWPORT_HEIGHT});
  await gotoHydrated(page, '/');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('main').getByText('Open…', {exact: true}).click();
  await (
    await choosing
  ).setFiles({
    name: 'cell-links.typerion.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(NOTEBOOK)
  });
  await expect(page).toHaveURL(/\/drafts\/[a-z2-7]+\/edit$/);
  await expect(page.getByRole('article', {name: 'Cell target-code', exact: true})).toContainText('answer');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const address = page.url();

  for (const mode of ['Edit', 'Preview'] as const) {
    if (mode === 'Preview') {
      if (isMobile) {
        await choosePreview(page);
      } else {
        await page
          .getByRole('radio', {name: 'Preview', exact: true})
          .locator('xpath=ancestor::label')
          .click();
      }
    }
    for (const [label, target] of [
      ['Go to code', 'cell-target-code'],
      ['Go to prose', 'cell-target-text']
    ] as const) {
      await page.getByRole('link', {name: label, exact: true}).click();
      await expect(page).toHaveURL(new RegExp(`#${target}$`));
      await expectClearOfBar(page, target);
      await page.screenshot({path: test.info().outputPath(`${mode}-${target}.png`)});
    }
  }

  if (isMobile) {
    await page.getByRole('button', {name: 'More actions', exact: true}).click();
    await page.getByRole('menuitemradio', {name: 'Edit', exact: true}).click();
    await expect(page.getByRole('radio', {name: 'Edit', exact: true, includeHidden: true})).toBeChecked();
  } else {
    await page.getByRole('radio', {name: 'Edit', exact: true}).locator('xpath=ancestor::label').click();
  }
  await gotoHydrated(page, `${address}#cell-target-code`);
  await expect(page.getByRole('article', {name: 'Cell target-code', exact: true})).toContainText('answer');
  await expectClearOfBar(page, 'cell-target-code');
});

test('a library reader opens a cell fragment clear of the page bar', async ({page, isMobile}) => {
  await page.setViewportSize({width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH, height: VIEWPORT_HEIGHT});
  await gotoHydrated(page, '/examples/text-cells#cell-formulas');
  await expect(page.locator('#cell-formulas')).toContainText('Formulas');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expectClearOfBar(page, 'cell-formulas');
  await page.screenshot({path: test.info().outputPath('reader-cell-formulas.png')});
});

/*
 * Helpers.
 */

/** Waits for the linked cell to rest below the bar, within the same floating gap. */
async function expectClearOfBar(page: Page, targetId: string): Promise<void> {
  const readPlacement = () =>
    page.evaluate(target => {
      const cell = document.getElementById(target);
      const bar = document.querySelector('[data-page-bar]');
      if (cell === null || bar === null) {
        throw new Error('Missing cell or page bar');
      }
      const top = cell.getBoundingClientRect().top;
      const barBottom = bar.getBoundingClientRect().bottom;
      const margin = Number.parseFloat(getComputedStyle(cell).scrollMarginTop);
      const root = getComputedStyle(document.documentElement);
      const gap =
        Number.parseFloat(root.getPropertyValue('--ty-spacing-floating-gap')) *
        Number.parseFloat(root.fontSize);
      return {
        top,
        barBottom,
        margin,
        gap,
        clearance: top - barBottom,
        width: window.innerWidth,
        isCoarse: matchMedia('(pointer: coarse)').matches
      };
    }, targetId);
  await expect
    .poll(async () => {
      const placement = await readPlacement();
      return placement.clearance >= placement.gap - EDGE_TOLERANCE_PX &&
        Math.abs(placement.top - placement.margin) <= EDGE_TOLERANCE_PX
        ? 'clear'
        : JSON.stringify(placement);
    })
    .toBe('clear');
  await test.info().attach(`clearance-${targetId}`, {
    body: JSON.stringify(await readPlacement()),
    contentType: 'application/json'
  });
}
