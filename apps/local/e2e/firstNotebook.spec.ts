import type {Page} from '@playwright/test';

import {choosePreview, gotoHydrated, openSidebar, waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const MISTYPED_SOURCE = "export const answer: number = 'six';";

const CELL_SOURCE = 'export const answer: number = 6 * 7;';

const EDITOR_LOAD_MS = 20_000;
const SIDEBAR_GEOMETRY_TOLERANCE_PX = 0.5;

/** A draft's address, whose id also names its sandbox. */
const EDIT_PATH = /\/drafts\/([a-z2-7]+)\/edit$/;

/** The unknown page's title as the server writes it, which may escape the apostrophe. */
const SERVER_NOT_FOUND_TITLE = /<title>This page doesn(?:'|&#x27;|&#39;)t exist · Typerion<\/title>/;

/*
 * Tests.
 */

test('a new notebook checks and runs a TypeScript cell in its sandbox, and a reload keeps the edit', async ({
  page
}, testInfo) => {
  await gotoHydrated(page, '/');
  const openingSidebar = await openSidebar(page);
  await expect(openingSidebar.getByRole('heading', {name: 'Browser', exact: true})).toHaveCount(0);
  await openingSidebar.getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect(page).toHaveURL(EDIT_PATH);
  const notebookId = EDIT_PATH.exec(page.url())?.[1];
  const notebookPath = new URL(page.url()).pathname;

  const source = page.locator('.cm-content[aria-label="Source of cell cell-1"]');
  await expect(source).toBeFocused();
  await expect(page.locator('[data-example-ghost]')).toBeVisible();
  await source.click();
  await page.keyboard.type(MISTYPED_SOURCE);
  await expect(source.locator('.cm-placeholder')).toHaveCount(0);
  await expect(page.locator('[data-example-ghost]')).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^1 type error · \d+ ms$/)})
  ).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(CELL_SOURCE);
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible();

  await page.getByRole('button', {name: 'Run cell cell-1'}).click();
  const exports = page.getByRole('group', {name: 'Exports'});
  await expect(exports).toContainText('answer');
  await expect(exports).toContainText('42');
  await expectSandboxOutOfProcess(page, `http://${notebookId}.localhost:`);
  await page.screenshot({path: testInfo.outputPath('ran.png'), fullPage: true});

  await page.reload();
  // The editor's code loads after the page hydrates, which a cold dev server takes a while to serve.
  await expect(source).toHaveText(CELL_SOURCE, {timeout: EDITOR_LOAD_MS});
  // A reload is this page coming back, never another tab's change to choose against.
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible();
  const savedSidebar = await openSidebar(page);
  await expect(savedSidebar.getByRole('heading', {name: 'Browser', exact: true})).toBeVisible();
  await expect(savedSidebar.locator(`a[href="${notebookPath}"]`)).toHaveAttribute('aria-current', 'page');
  await page.screenshot({path: testInfo.outputPath('reloaded.png'), fullPage: true});
});

test('the default sidebar paints its kept row before hydration without moving it', async ({
  page
}, testInfo) => {
  await gotoHydrated(page, '/');
  const sidebar = await openSidebar(page);
  await sidebar.getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect(page).toHaveURL(EDIT_PATH);
  const notebookPath = new URL(page.url()).pathname;
  const gate = Promise.withResolvers<void>();
  await page.route('**/*', async route => {
    if (route.request().resourceType() === 'script') {
      await gate.promise;
    }
    await route.fallback();
  });
  try {
    await page.goto(notebookPath, {waitUntil: 'commit'});
    await page.waitForFunction(() => document.readyState !== 'loading');
    const opener = page.getByRole('button', {name: 'Show sidebar', exact: true});
    if (await opener.isVisible()) {
      await opener.click();
    }
    const row = page.getByRole('region', {name: 'Browser', exact: true}).locator(`a[href="${notebookPath}"]`);
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('aria-current', 'page');
    await page.evaluate(() => document.fonts.ready);
    const earlySidebar = page.getByRole('navigation', {name: 'Your notebooks', exact: true});
    await expect.poll(() => earlySidebar.evaluate(nav => nav.getBoundingClientRect().left)).toBe(0);
    const before = await row.boundingBox();
    gate.resolve();
    await page.unrouteAll({behavior: 'wait'});
    await waitForHydration(page);
    if (testInfo.project.use.isMobile === true) {
      await expect(page.getByRole('dialog', {name: 'Your notebooks', exact: true})).toBeVisible();
    }
    await openSidebar(page);
    // The kept row is painted into a busy list until the notebooks load, and then the loaded list takes
    // its place in one commit. Measure the loaded row, not the one on its way out.
    await expect(
      page.getByRole('region', {name: 'Browser', exact: true}).locator('ul[aria-busy]')
    ).toHaveCount(0);
    const after = await row.boundingBox();
    if (before === null || after === null) {
      throw new Error('The kept notebook row needs a box before and after hydration.');
    }
    for (const dimension of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(after[dimension] - before[dimension]), dimension).toBeLessThanOrEqual(
        SIDEBAR_GEOMETRY_TOLERANCE_PX
      );
    }
  } finally {
    gate.resolve();
    await page.unrouteAll({behavior: 'wait'});
  }
});

test("a tab names the page it shows, and a draft's follows its title as it's typed", async ({page}) => {
  await gotoHydrated(page, '/');
  await expect(page).toHaveTitle('Typerion');
  await (await openSidebar(page)).getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect(page).toHaveTitle('Untitled · Typerion');
  await page.getByRole('textbox', {name: 'Title'}).fill('Tide tables');
  await expect(page).toHaveTitle('Tide tables · Typerion');
  await page.goBack();
  await expect(page).toHaveTitle('Typerion');
});

test('a draft address opens its editor, and an unknown one offers a way home', async ({page}, testInfo) => {
  await page.goto('/drafts/abcdefghijklmnop');
  await expect(page).toHaveURL(/\/drafts\/abcdefghijklmnop\/edit$/);
  await expect(page.getByRole('heading', {name: "This notebook doesn't exist"})).toBeVisible();
  await expect(page.locator('[data-page-bar]').getByText('Not found', {exact: true})).toBeVisible();
  await expect(page).toHaveTitle('Not found · Typerion');
  // Caret hiding edits input styles while these screenshots can overlap hydration.
  await page.screenshot({path: testInfo.outputPath('missing-draft.png'), fullPage: true, caret: 'initial'});

  const missing = await page.goto('/no/such/page');
  expect(missing?.status()).toBe(404);
  // The server names this page itself, before any script runs.
  expect(await missing?.text()).toMatch(SERVER_NOT_FOUND_TITLE);
  await expect(
    page.locator('[data-page-bar]').getByText("This page doesn't exist", {exact: true})
  ).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('not-found.png'), fullPage: true, caret: 'initial'});
  await waitForHydration(page);
  await page.getByRole('main').getByRole('link', {name: 'Back to the home page'}).click();
  await expect(page.getByRole('heading', {name: 'Typerion'})).toBeVisible();
});

test.describe('in a browser set to German', () => {
  test.use({locale: 'de-DE'});

  test('the page hydrates without a mismatch, though the locale mark lands on it first', async ({page}) => {
    const mismatches: string[] = [];
    page.on('console', message => {
      if (message.type() === 'error' && /hydrat|didn’t match|didn't match/i.test(message.text())) {
        mismatches.push(message.text());
      }
    });

    await gotoHydrated(page, '/');

    await expect(page.locator('html')).toHaveAttribute('data-locale-pending', '');
    expect(mismatches).toEqual([]);
  });
});

test('the optional example keeps its cell still while the editor loads', async ({page}) => {
  await gotoHydrated(page, '/');
  const loading = Promise.withResolvers<void>();
  await page.route(/\/cellEditorView(?:\.ts|-[^/]+\.js)(?:\?|$)/, async route => {
    await loading.promise;
    await route.fallback();
  });
  try {
    await (await openSidebar(page)).getByRole('button', {name: 'New notebook', exact: true}).click();
    const cell = page.getByRole('article', {name: 'Cell cell-1', exact: true});
    await expect(cell.getByRole('region', {name: 'Source of cell cell-1', exact: true})).toBeVisible();
    await expect(page.locator('[data-example-ghost]')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = await cell.boundingBox();
    loading.resolve();
    await expect(cell.getByRole('textbox', {name: 'Source of cell cell-1', exact: true})).toBeVisible();
    expect(await cell.boundingBox()).toEqual(before);
  } finally {
    loading.resolve();
    await page.unrouteAll({behavior: 'wait'});
  }
});

for (const language of ['ts', 'py', 'r'] as const) {
  test(`${language} accepts an optional example without running, then its slider updates the sentence`, async ({
    page
  }, testInfo) => {
    test.setTimeout(120_000);
    await page.addInitScript(value => localStorage.setItem('typerion:last-cell-language', value), language);
    await gotoHydrated(page, '/');
    await (await openSidebar(page)).getByRole('button', {name: 'New notebook', exact: true}).click();
    const cell = page.getByRole('article', {name: 'Cell cell-1', exact: true});
    const source = cell.getByRole('textbox', {name: 'Source of cell cell-1', exact: true});
    await expect(source).toBeFocused();
    await expect(page.locator('[data-example-ghost]')).toBeVisible();
    if (testInfo.project.name === 'phone') {
      await cell.getByRole('button', {name: 'Use this example', exact: true}).click();
    } else {
      await source.press('Tab');
    }
    await expect(page.locator('[data-example-ghost]')).toHaveCount(0);
    await expect(cell.getByRole('slider')).toHaveCount(0);
    await expect(page.getByText(/^No type errors · \d+ ms$/)).toBeVisible();
    await expect(cell.getByRole('status', {name: 'Not run', exact: true})).toBeVisible();
    await cell.getByRole('button', {name: 'Run cell cell-1', exact: true}).click();
    const output =
      language === 'ts'
        ? cell.getByRole('group', {name: 'Exports', exact: true})
        : cell.getByRole('list', {name: 'Console output', exact: true});
    await expect(output).toContainText('You chose 5.');
    await cell.getByRole('slider').fill('7');
    await expect(output).toContainText('You chose 7.');
  });
}

test('an ignored example stays gone after clearing, previewing and reloading', async ({page}) => {
  await gotoHydrated(page, '/');
  await (await openSidebar(page)).getByRole('button', {name: 'New notebook', exact: true}).click();
  const source = page.getByRole('textbox', {name: 'Source of cell cell-1', exact: true});
  await expect(source).toBeFocused();
  await source.press('x');
  await expect(page.locator('[data-example-ghost]')).toHaveCount(0);
  await source.press('Backspace');
  await expect(page.locator('[data-example-ghost]')).toHaveCount(0);
  await choosePreview(page);
  const modes = page.getByRole('radiogroup', {name: 'Mode', exact: true});
  if (await modes.isVisible()) {
    await modes.getByRole('radio', {name: 'Edit', exact: true}).click();
  } else {
    await page.getByRole('button', {name: 'More actions', exact: true}).click();
    await page.getByRole('menuitemradio', {name: 'Edit', exact: true}).click();
  }
  await expect(source).toBeVisible();
  await expect(page.locator('[data-example-ghost]')).toHaveCount(0);
  await page.reload();
  await expect(source).toBeVisible();
  await expect(page.locator('[data-example-ghost]')).toHaveCount(0);
});

test('adding a language remembers it for a new notebook without changing an existing one', async ({page}) => {
  await gotoHydrated(page, '/');
  await (await openSidebar(page)).getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect(page).toHaveURL(EDIT_PATH);
  const originalPath = new URL(page.url()).pathname;
  await page.getByRole('button', {name: 'Add a Python cell', exact: true}).click();
  await expect(page.getByRole('article', {name: 'Cell cell-2', exact: true})).toBeVisible();
  await expect(page.locator('[data-example-ghost]')).toHaveCount(0);
  await page.reload();
  await waitForHydration(page);
  await (await openSidebar(page)).getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect(
    page.getByRole('article', {name: 'Cell cell-1', exact: true}).getByLabel('Python', {exact: true})
  ).toBeVisible();
  await expect(page.locator('[data-example-ghost]')).toBeVisible();
  await page.goto(originalPath);
  await expect(
    page.getByRole('article', {name: 'Cell cell-1', exact: true}).getByLabel('TypeScript', {exact: true})
  ).toBeVisible();
  await expect(page.locator('[data-example-ghost]')).toHaveCount(0);
});

/*
 * Helpers.
 */

/**
 * Chromium lists a frame as a target of its own only when it runs out of the page's process, so notebook
 * code that never yields can't freeze the app's tab.
 */
async function expectSandboxOutOfProcess(page: Page, sandboxPrefix: string): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const {targetInfos} = (await session.send('Target.getTargets')) as {
    targetInfos: readonly {readonly type: string; readonly url: string}[];
  };
  expect(targetInfos.filter(target => target.type === 'iframe').map(target => target.url)).toContainEqual(
    expect.stringContaining(sandboxPrefix)
  );
}
