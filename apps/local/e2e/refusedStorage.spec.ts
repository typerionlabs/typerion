/*
 * A browser that keeps nothing, as a private window may, says so when a notebook is started or opened,
 * and the pages that need no storage still work.
 */

import type {Page} from '@playwright/test';

import {gotoHydrated, openNotebookText, openSidebar} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const REFUSED = 'This browser refuses to keep notebooks, as a private window may.';

/** Takes IndexedDB away before the app's code runs, as a browser without it would. */
const WITHOUT_INDEXED_DB = `Object.defineProperty(window, 'indexedDB', {configurable: true, get: () => undefined});`;

const REFUSING_BROWSERS = [
  {name: 'no IndexedDB', script: WITHOUT_INDEXED_DB},
  {
    name: 'an IndexedDB getter that throws',
    script: `Object.defineProperty(window, 'indexedDB', {configurable: true, get() { throw new DOMException('Storage is unavailable', 'SecurityError'); }});`
  },
  {
    name: 'an IndexedDB open that throws',
    script: `IDBFactory.prototype.open = () => { throw new DOMException('Storage is unavailable', 'SecurityError'); };`
  }
] as const;

const NOTEBOOK_TEXT =
  "---\ntyperion: 1\ntitle: 'Kept nowhere'\n---\n\n```ts {#answer}\nexport const answer = 42;\n```\n";

/*
 * Tests.
 */

for (const {name, script} of REFUSING_BROWSERS) {
  test(`a browser with ${name} reports refused storage and its other pages still work`, async ({page}) => {
    await page.addInitScript(script);
    await gotoHydrated(page, '/');

    const sidebar = await openSidebar(page);
    const newNotebook = sidebar.getByRole('button', {name: 'New notebook', exact: true});
    await newNotebook.click();
    await expect(newNotebook).toHaveAccessibleDescription(REFUSED);
    await expect(sidebar.getByRole('region', {name: 'Notebooks'}).getByRole('alert')).toHaveText(REFUSED);

    await gotoHydrated(page, '/');
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('main').getByText('Open…', {exact: true}).click();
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
}

test('a private context cannot read another profile’s draft, while its original source survives reload', async ({
  page,
  browser
}, testInfo) => {
  await openNotebookText(page, 'kept.typerion.md', NOTEBOOK_TEXT);
  const notice = page.locator('[data-browser-storage-notice] [role="status"]');
  await expect(notice).toContainText('In a private window, it will not be kept after the window closes.');
  await expect(notice).toContainText('Download in the notebook menu keeps a copy.');
  await page.getByRole('textbox', {name: 'Title', exact: true}).click();
  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toBeFocused();
  const noticeBox = await notice.boundingBox();
  expect(noticeBox).not.toBeNull();
  expect(noticeBox!.x).toBeGreaterThanOrEqual(0);
  expect(noticeBox!.x + noticeBox!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({path: testInfo.outputPath('browser-storage-notice.png')});
  await notice.getByRole('button', {name: 'Got it', exact: true}).click();
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  await title.fill('A profile-local calculation');
  await title.press('Tab');
  await expect.poll(async () => (await readStoredDraft(page)).text).toContain('A profile-local calculation');
  const draftUrl = page.url();
  const privateContext = await browser.newContext();
  try {
    const privatePage = await privateContext.newPage();
    await privatePage.goto(draftUrl);
    await expect(privatePage.getByRole('heading', {name: "This notebook doesn't exist"})).toBeVisible();
  } finally {
    await privateContext.close();
  }
  await page.reload();
  await expect(title).toHaveValue('A profile-local calculation');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('a full store leaves edits on the page and in its journal until a reload can save them', async ({
  page
}) => {
  await openNotebookText(page, 'kept.typerion.md', NOTEBOOK_TEXT);
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  await expect(title).toHaveValue('Kept nowhere');
  await page.getByRole('button', {name: 'Got it', exact: true}).click();
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
  });
  await title.fill('Recovered edits');
  await title.press('Tab');
  await expect(page.locator('[data-save-state="failed"]')).toBeVisible();
  await expect(page.locator('[data-save-state="saved"]')).toHaveCount(0);
  await expect(title).toHaveValue('Recovered edits');
  const why = page.getByRole('button', {name: 'Why it’s not saved', exact: true});
  const failure = /Couldn’t save\. This browser's storage is full\..*Download keeps a copy\./;
  if (await why.isVisible()) {
    await why.click();
    const tooltip = page.getByRole('tooltip', {includeHidden: true});
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText(failure);
  } else {
    await expect(page.locator('[data-save-state="failed"]')).toContainText(failure);
  }
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  expect(
    await page.evaluate(() =>
      Object.entries(localStorage).some(
        ([key, value]) => key.startsWith('typerion:draft-journal:') && value.includes('Recovered edits')
      )
    )
  ).toBe(true);
  expect((await readStoredDraft(page)).text).toContain('Kept nowhere');

  await page.reload();
  await expect(title).toHaveValue('Recovered edits');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  expect((await readStoredDraft(page)).text).toContain('Recovered edits');
});

test('corrupt journals leave the saved draft usable and are not overwritten by a save', async ({page}) => {
  await openNotebookText(page, 'kept.typerion.md', NOTEBOOK_TEXT);
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  await expect(title).toHaveValue('Kept nowhere');
  const id = new URL(page.url()).pathname.split('/')[2];
  const journals = {
    [`typerion:draft-journal:${id}:broken-json`]: '{unfinished',
    [`typerion:draft-journal:${id}:wrong-shape`]: JSON.stringify({text: 42, over: '1', at: 1})
  };
  await page.evaluate(entries => {
    for (const [key, value] of Object.entries(entries)) {
      localStorage.setItem(key, value);
    }
  }, journals);

  await page.reload();
  await expect(title).toHaveValue('Kept nowhere');
  await title.fill('Still editable');
  await title.press('Tab');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await expect.poll(async () => (await readStoredDraft(page)).text).toContain('Still editable');
  expect(
    await page.evaluate(
      keys => Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])),
      Object.keys(journals)
    )
  ).toEqual(journals);
});

test('malformed draft text stays intact while another notebook can still be edited', async ({page}) => {
  await openNotebookText(page, 'kept.typerion.md', NOTEBOOK_TEXT);
  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue('Kept nowhere');
  const damaged = NOTEBOOK_TEXT.replace('export const answer = 42;\n```\n', 'export const answer = 42;\n');
  const id = new URL(page.url()).pathname.split('/')[2];
  await page.evaluate(
    async ({id, text}) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open('typerion');
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction('drafts', 'readwrite');
          const store = transaction.objectStore('drafts');
          const reading = store.get(id);
          reading.onsuccess = () => store.put({...reading.result, text});
          transaction.oncomplete = () => resolve();
          transaction.onabort = () => reject(transaction.error);
        });
      } finally {
        database.close();
      }
    },
    {id, text: damaged}
  );

  await page.reload();
  await expect(page.getByRole('heading', {name: "This notebook can't be opened"})).toBeVisible();
  await expect(page.getByText(/Its file can't be read at line/)).toBeVisible();
  expect((await readStoredDraft(page)).text).toBe(damaged);
  const sidebar = await openSidebar(page);
  await sidebar.getByRole('button', {name: 'New notebook', exact: true}).click();
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  await title.fill('Unaffected notebook');
  await title.press('Tab');
  await expect.poll(async () => (await readStoredDraft(page)).text).toContain('Unaffected notebook');
  expect((await readStoredDraft(page, id)).text).toBe(damaged);
});

/*
 * Helpers.
 */

/** @sideEffect Reads the draft directly from IndexedDB. */
async function readStoredDraft(
  page: Page,
  id = new URL(page.url()).pathname.split('/')[2]
): Promise<{readonly text: string}> {
  return page.evaluate(async notebookId => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open('typerion');
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    try {
      return await new Promise<{readonly text: string}>((resolve, reject) => {
        const reading = database.transaction('drafts').objectStore('drafts').get(notebookId);
        reading.onsuccess = () => resolve(reading.result);
        reading.onerror = () => reject(reading.error);
      });
    } finally {
      database.close();
    }
  }, id);
}
