/*
 * The browser's Back and Forward move between notebooks, and the sidebar stays one sidebar from the
 * front page into a notebook.
 */

import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {gotoHydrated, openSidebar} from './page.fixture.ts';

/*
 * Constants.
 */

const EDIT_PATH = /\/drafts\/([a-z2-7]+)\/edit$/;

const EDITOR_LOAD_MS = 20_000;

/*
 * Tests.
 */

test('Back and Forward move between notebooks opened from the sidebar', async ({page}) => {
  await gotoHydrated(page, '/');
  const alpha = await openNotebook(page, 'Alpha', 'alpha');
  await page.goto('/');
  const beta = await openNotebook(page, 'Beta', 'beta');

  await (await openSidebar(page)).getByRole('link', {name: 'Alpha', exact: true}).click();
  await expectNotebook(page, alpha, 'alpha');

  await page.goBack();
  await expectNotebook(page, beta, 'beta');

  await page.goForward();
  await expectNotebook(page, alpha, 'alpha');
});

test('the sidebar stays one sidebar from the front page into a notebook', async ({page}) => {
  await gotoHydrated(page, '/');
  // The shell's own sidebar, which a phone shows in a drawer and a desktop beside the page.
  const sidebar = page.locator('nav[aria-label="Your notebooks"]').first();
  await sidebar.evaluate(element => {
    (element as HTMLElement & {keptAcrossPages?: true}).keptAcrossPages = true;
  });

  await openNotebook(page, 'Alpha', 'alpha');

  expect(
    await sidebar.evaluate(element => (element as HTMLElement & {keptAcrossPages?: true}).keptAcrossPages)
  ).toBe(true);
});

/*
 * Helpers.
 */

/**
 * Opens a one-cell notebook titled `title` from the front page, and answers its editor's path.
 * @sideEffect Adds a draft to this browser.
 */
async function openNotebook(page: Page, title: string, cellName: string): Promise<string> {
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('region', {name: 'Open notebook', exact: true}).locator('label[for]').click();
  await (
    await choosing
  ).setFiles({
    name: `${cellName}.typerion.md`,
    mimeType: 'text/markdown',
    buffer: Buffer.from(
      `---\ntyperion: 1\ntitle: '${title}'\n---\n\n\`\`\`ts {#${cellName}}\nexport const ${cellName} = 1;\n\`\`\`\n`
    )
  });
  await expect(page).toHaveURL(EDIT_PATH);
  await expectNotebook(page, new URL(page.url()).pathname, cellName);
  return new URL(page.url()).pathname;
}

async function expectNotebook(page: Page, path: string, cellName: string): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(page.locator(`.cm-content[aria-label="Source of cell ${cellName}"]`)).toBeVisible({
    timeout: EDITOR_LOAD_MS
  });
}
