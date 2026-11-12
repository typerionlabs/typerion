/*
 * Pointing at a link readies its page, so the click that follows has less to fetch.
 */

import {expect, test} from '@playwright/test';

import {gotoHydrated, openSidebar} from './page.fixture.ts';

/*
 * Constants.
 */

/** The editor route's own module, which the home page doesn't load until a draft is opened. */
const EDIT_ROUTE_MODULE = /\/routes\/_shell\/drafts\/(?:\$|%24)id\/edit\.tsx/;

const EDIT_PATH = /\/drafts\/[a-z2-7]+\/edit$/;

/*
 * Tests.
 */

test("pointing at a notebook in the sidebar fetches its page's code before any click", async ({page}) => {
  await gotoHydrated(page, '/');
  await (await openSidebar(page)).getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect(page).toHaveURL(EDIT_PATH);

  await gotoHydrated(page, '/');
  const requested = page.waitForRequest(EDIT_ROUTE_MODULE);
  await (await openSidebar(page)).getByRole('link', {name: 'Untitled', exact: true}).hover();
  await requested;
  await expect(page).not.toHaveURL(EDIT_PATH);
});
