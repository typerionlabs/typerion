/*
 * A part of a working page whose code is gone, as on a page left open across a deploy, never takes the
 * page down: the part stays out, the page says it couldn't finish loading, and the part loads the next
 * time it's asked for once its code is back.
 */

import type {Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const NOTICE = 'This page couldn’t finish loading.';

const NARROW = {width: 390, height: 844};

/*
 * Tests.
 */

test('a dialog whose code is gone says so, leaves the page working, and opens once its code is back', async ({
  page
}) => {
  const chunk = await holdChunk(page, 'ShortcutsDialog');
  await gotoHydrated(page, '/');

  await page.keyboard.press('?');

  await expect(page.getByRole('status').filter({hasText: NOTICE})).toBeVisible();
  await expect(page.getByRole('status').getByRole('link', {name: 'Reload'})).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true})).toBeEnabled();
  await expect(page.getByRole('dialog', {name: 'Keyboard shortcuts'})).toBeHidden();
  expect(chunk.misses).toBeGreaterThan(0);

  await chunk.restore();
  await page.keyboard.press('?');

  await expect(page.getByRole('dialog', {name: 'Keyboard shortcuts'})).toBeVisible();
});

test("a column's options whose code is gone stay closed, say so, and open on the next press", async ({
  page
}) => {
  const chunk = await holdChunk(page, 'ColumnPanel');
  await gotoHydrated(page, '/examples/charts');
  const options = page.getByRole('button', {name: /^Options for column /}).first();

  await options.click();

  await expect(page.getByRole('status').filter({hasText: NOTICE})).toBeVisible();
  await expect(options).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();

  await chunk.restore();
  await options.click();

  await expect(page.getByRole('group', {name: /^Column /})).toBeVisible();
});

test("a narrow window's drawer whose code is gone leaves the page, says so, and opens once its code is back", async ({
  page
}) => {
  // Only a narrow window loads the drawer.
  await page.setViewportSize(NARROW);
  const chunk = await holdChunk(page, 'SidebarDrawer');
  await gotoHydrated(page, '/');

  await expect(page.getByRole('status').filter({hasText: NOTICE})).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true})).toBeEnabled();

  await chunk.restore();
  await page.getByRole('button', {name: 'Show sidebar', exact: true}).click();

  await expect(page.getByRole('dialog', {name: 'Your notebooks', exact: true})).toBeVisible();
});

/*
 * Helpers.
 */

/**
 * Answers the built chunk named `name` with a 404, as a server that has moved on to the next deploy
 * does, until `restore`.
 * @sideEffect Routes the page's requests for the chunk.
 */
async function holdChunk(
  page: Page,
  name: string
): Promise<{readonly misses: number; readonly restore: () => Promise<void>}> {
  const pattern = `**/assets/${name}-*.js`;
  const chunk = {
    misses: 0,
    restore: () => page.unroute(pattern)
  };
  await page.route(pattern, async route => {
    chunk.misses += 1;
    await route.fulfill({status: 404, body: ''});
  });
  return chunk;
}
