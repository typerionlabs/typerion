import type {Page} from '@playwright/test';

import {gotoHydrated, waitForRuntimeIdle, waitForStillPage} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

test('a link to a definition keeps its cell in view while the article above it draws', async ({page}) => {
  await page.goto('/examples/stars?definition=measuredByName');
  await expect(page).toHaveURL(/\/examples\/stars#cell-measured$/);
  const section = page.locator('li[aria-label="Cell measured"]');
  await expect(section.locator('[data-marked-line="1"]')).toBeAttached();
  await expect(section).toBeInViewport();
  const top = await readTop(page);

  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await waitForRuntimeIdle(page);
  await waitForStillPage(page);

  await expect(section).toBeInViewport();
  expect(Math.abs((await readTop(page)) - top)).toBeLessThan(2);
});

test('says so when a linked notebook defines no such name', async ({page}) => {
  await gotoHydrated(page, '/examples/stars?definition=noSuchName');
  await expect(
    page.getByRole('status').filter({hasText: 'This notebook doesn’t define noSuchName.'})
  ).toBeVisible();
  await expect(page).toHaveURL(/\/examples\/stars$/);
  await expect(page.locator('[data-marked-line]')).toHaveCount(0);
});

/*
 * Helpers.
 */

async function readTop(page: Page): Promise<number> {
  return page
    .locator('li[aria-label="Cell measured"]')
    .evaluate(element => element.getBoundingClientRect().top);
}
