import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

/*
 * Constants.
 */

const MISTYPED_SOURCE = "export const answer: number = 'six';";

const CELL_SOURCE = 'export const answer: number = 6 * 7;';

const EDITOR_LOAD_MS = 20_000;

/** A draft's address, whose id also names its sandbox. */
const EDIT_PATH = /\/drafts\/([a-z2-7]+)\/edit$/;

/*
 * Tests.
 */

test('a new notebook checks and runs a TypeScript cell in its sandbox, and a reload keeps the edit', async ({
  page
}, testInfo) => {
  await gotoHydrated(page, '/');
  await page.getByRole('button', {name: 'New notebook'}).click();
  await expect(page).toHaveURL(EDIT_PATH);
  const notebookId = EDIT_PATH.exec(page.url())?.[1];

  const source = page.locator('.cm-content[aria-label="Source of cell cell-1"]');
  await source.click();
  await page.keyboard.type(MISTYPED_SOURCE);
  await expect(page.getByRole('status').filter({hasText: /^1 type error$/})).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(CELL_SOURCE);
  await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();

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
  await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Untitled'})).toHaveAttribute('aria-current', 'page');
  await page.screenshot({path: testInfo.outputPath('reloaded.png'), fullPage: true});
});

test('a draft address opens its editor, and an unknown one offers a way home', async ({page}, testInfo) => {
  await page.goto('/drafts/abcdefghijklmnop');
  await expect(page).toHaveURL(/\/drafts\/abcdefghijklmnop\/edit$/);
  await expect(page.getByRole('heading', {name: 'This notebook isn’t here'})).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('missing-draft.png'), fullPage: true});

  const missing = await page.goto('/no/such/page');
  expect(missing?.status()).toBe(404);
  await page.screenshot({path: testInfo.outputPath('not-found.png'), fullPage: true});
  await waitForHydration(page);
  await page.getByRole('main').getByRole('link', {name: 'Go home'}).click();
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

/*
 * Helpers.
 */

/** @sideEffect Opens `path`, and waits until its page has hydrated. */
async function gotoHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await waitForHydration(page);
}

/**
 * Waits until React has taken over the server's markup. A press before then reaches no handler, so a
 * spec that presses at once would test the network rather than the app.
 */
async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const control = document.querySelector('nav button');
    // React tags each element it hydrates with its own properties.
    return control !== null && Object.keys(control).some(key => key.startsWith('__reactProps'));
  });
}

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
