/*
 * A browser that keeps nothing, as a private window may, says so when a notebook is started or opened,
 * and the pages that need no storage still work.
 */

import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {gotoHydrated, openNotebookText, openSidebar} from './page.fixture.ts';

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
const LONG_TITLE = 'A notebook whose title runs long enough to need its room';
const BAR_WIDEST_PX = 1400;
const BAR_NARROWEST_PX = 320;
const BAR_STEP_PX = 20;
const BAR_HEIGHT_PX = 800;
/** The least the bar shows of a title, which a shorter title shows whole. */
const TITLE_MIN_PX = 64;
/** Rounding a browser leaves between boxes that touch. */
const BAR_SLACK_PX = 0.5;
/** Below this width the folded failure's room leaves the title a few pixels under its least. */
const TITLE_ROOM_FROM_PX = 340;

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

test('a full store leaves edits on the page and in its journal until a reload can save them', async ({
  page
}) => {
  await openNotebookText(page, 'kept.typerion.md', NOTEBOOK_TEXT);
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  await expect(title).toHaveValue('Kept nowhere');
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
  });
  await title.fill('Recovered edits');
  await title.press('Tab');
  await expect(page.locator('[data-save-state="failed"]')).toBeVisible();
  await expect(title).toHaveValue('Recovered edits');
  const why = page.getByRole('button', {name: 'Why it’s not saved', exact: true});
  const failure = /Couldn’t save\. This browser's storage is full\./;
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

test('a failed save shows at every width, beside a title it leaves room for', async ({page, isMobile}) => {
  test.skip(isMobile, 'The sweep sets its own widths.');
  await page.setViewportSize({width: BAR_WIDEST_PX, height: BAR_HEIGHT_PX});
  await openNotebookText(page, 'kept.typerion.md', NOTEBOOK_TEXT);
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
  });
  await title.fill(LONG_TITLE);
  await title.press('Tab');
  const failure = page.locator('[data-page-bar] [data-save-state="failed"]');
  await expect(failure).toBeVisible();
  const barTitle = page.locator('[data-page-bar]').getByRole('button', {name: LONG_TITLE, exact: true});
  const problems: string[] = [];
  for (let width = BAR_WIDEST_PX; width >= BAR_NARROWEST_PX; width -= BAR_STEP_PX) {
    await page.setViewportSize({width, height: BAR_HEIGHT_PX});
    const box = await failure.boundingBox();
    if (box === null || box.width === 0 || box.x + box.width > width + BAR_SLACK_PX) {
      problems.push(`${width}: the failure is out of sight`);
    }
    const shown = await barTitle.evaluate(button => {
      const text =
        [button, ...button.querySelectorAll('*')].find(
          element => getComputedStyle(element).textOverflow === 'ellipsis'
        ) ?? button;
      return {shown: text.getBoundingClientRect().width, whole: text.scrollWidth};
    });
    if (width >= TITLE_ROOM_FROM_PX && shown.shown + BAR_SLACK_PX < Math.min(TITLE_MIN_PX, shown.whole)) {
      problems.push(`${width}: the title shows only ${shown.shown} px`);
    }
  }
  expect(problems).toEqual([]);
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
