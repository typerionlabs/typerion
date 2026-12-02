import {gotoHydrated, openSidebar} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

test('a failed article loader keeps one working sidebar around the error page', async ({page}) => {
  await gotoHydrated(page, '/');
  await page.route('**/_serverFn/**', route => route.abort('failed'));
  await page.locator('main a[href^="/examples/"]').first().click();

  await expect(page.getByRole('heading', {name: 'This page couldn’t be shown', exact: true})).toBeVisible();
  const sidebar = await openSidebar(page);
  await expect(page.getByRole('navigation', {name: 'Your notebooks', exact: true})).toHaveCount(1);
  await expect(page.getByRole('main')).toHaveCount(1);
  await sidebar.getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect(page).toHaveURL(/\/drafts\/[^/]+\/edit$/);
  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toBeVisible();
});
