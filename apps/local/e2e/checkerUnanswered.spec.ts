/*
 * A checker that never answers, because its worker couldn't load, leaves the notebook a way on: Check
 * again, or a Run, starts a fresh check rather than waiting on the one that went unanswered.
 */

import type {Page} from '@playwright/test';

import {gotoHydrated, openSidebar} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** The checker worker's own module, which the page fetches when the first check starts. */
const CHECKER_WORKER = /checkerWorker\.ts/;

const UNANSWERED = 'The checker stopped unexpectedly.';

const EDIT_PATH = /\/drafts\/[a-z2-7]+\/edit$/;

/*
 * Tests.
 */

test('a checker that failed to load once checks afresh when a cell is run', async ({page}) => {
  const failures = {left: 1};
  await page.route(CHECKER_WORKER, route => {
    if (failures.left === 0) {
      return route.fallback();
    }
    failures.left -= 1;
    return route.abort();
  });
  await openNewNotebook(page);

  await expect(page.getByRole('status').filter({hasText: UNANSWERED})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Check again', exact: true})).toBeVisible();

  await page.getByRole('button', {name: 'Run cell cell-1'}).click();
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible();
  await expect(page.getByRole('button', {name: 'Check again', exact: true})).toHaveCount(0);
});

test('a checker that never loads says so again on each Check again, and keeps the button', async ({page}) => {
  const fetches = {count: 0};
  await page.route(CHECKER_WORKER, route => {
    fetches.count += 1;
    return route.abort();
  });
  await openNewNotebook(page);
  await expect(page.getByRole('status').filter({hasText: UNANSWERED})).toBeVisible();
  const before = fetches.count;

  await page.getByRole('button', {name: 'Check again', exact: true}).click();

  await expect.poll(() => fetches.count).toBeGreaterThan(before);
  await expect(page.getByRole('status').filter({hasText: UNANSWERED})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Check again', exact: true})).toBeVisible();
});

/*
 * Helpers.
 */

/** @sideEffect Starts a notebook from the sidebar and waits for its editor. */
async function openNewNotebook(page: Page): Promise<void> {
  await gotoHydrated(page, '/');
  await (await openSidebar(page)).getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect(page).toHaveURL(EDIT_PATH);
}
