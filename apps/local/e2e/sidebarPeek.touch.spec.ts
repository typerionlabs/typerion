import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const HEADER_TOGGLE = '[data-page-bar] [data-sidebar-toggle]';
const NARROW_VIEWPORT = {width: 320, height: 844};

/*
 * Tests.
 */

test('touch never opens a hover peek and still opens its drawer', async ({page}) => {
  await page.setViewportSize(NARROW_VIEWPORT);
  await gotoHydrated(page, '/');
  await page.locator(HEADER_TOGGLE).dispatchEvent('pointerover', {pointerType: 'touch', bubbles: true});
  await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-peek');
  await page.locator(HEADER_TOGGLE).tap();
  await expect(page.getByRole('dialog', {name: 'Your notebooks', exact: true})).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-peek');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', {name: 'Your notebooks', exact: true})).toBeHidden();
});
