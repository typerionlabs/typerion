/*
 * A browser that keeps nothing, as a private window may, says so when a notebook is started or opened,
 * and the pages that need no storage still work.
 */

import {expect, test} from '@playwright/test';

import {gotoHydrated, openSidebar} from './page.fixture.ts';

/*
 * Constants.
 */

const REFUSED = 'This browser refuses to keep notebooks, as a private window may.';

/** Takes IndexedDB away before the app's code runs, as a browser without it would. */
const WITHOUT_INDEXED_DB = `Object.defineProperty(window, 'indexedDB', {configurable: true, get: () => undefined});`;

const NOTEBOOK_TEXT =
  "---\ntyperion: 1\ntitle: 'Kept nowhere'\n---\n\n```ts {#answer}\nexport const answer = 42;\n```\n";

/*
 * Tests.
 */

test('a browser with no IndexedDB says so when a notebook is started or opened, and its pages still work', async ({
  page
}) => {
  await page.addInitScript(WITHOUT_INDEXED_DB);
  await gotoHydrated(page, '/');

  const sidebar = await openSidebar(page);
  const newNotebook = sidebar.getByRole('button', {name: 'New notebook', exact: true});
  await newNotebook.click();
  await expect(newNotebook).toHaveAccessibleDescription(REFUSED);
  await expect(sidebar.getByRole('region', {name: 'Notebooks'}).getByRole('alert')).toHaveText(REFUSED);

  await gotoHydrated(page, '/');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('region', {name: 'Open notebook', exact: true}).locator('label[for]').click();
  await (
    await choosing
  ).setFiles({
    name: 'kept-nowhere.typerion.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(NOTEBOOK_TEXT)
  });
  await expect(
    page.getByRole('alert').filter({hasText: `Couldn’t open kept-nowhere.typerion.md: ${REFUSED}`})
  ).toBeVisible();

  await page.goto('/drafts/abcdefghijklmnop/edit');
  await expect(page.getByRole('main').getByRole('alert').filter({hasText: REFUSED})).toBeVisible();

  const guide = await page.request.get('/guide/start.md');
  expect(guide.status()).toBe(200);
  await page.goto('/no/such/page');
  await page.getByRole('main').getByRole('link', {name: 'Back to the home page'}).click();
  await expect(page.getByRole('heading', {name: 'Typerion'})).toBeVisible();
});
