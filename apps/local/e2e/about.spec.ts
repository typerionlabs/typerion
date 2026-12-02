import {gotoHydrated, openSidebar} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

test('About opens from the shared settings menu and shows a read-only notebook', async ({page, isMobile}) => {
  await gotoHydrated(page, '/');
  const settings = (await openSidebar(page)).getByRole('button', {name: 'Settings', exact: true});
  if (isMobile) {
    await settings.tap();
    await page.getByRole('menuitem', {name: 'About', exact: true}).tap();
  } else {
    await settings.focus();
    await settings.press('Enter');
    await page.getByRole('menuitem', {name: 'About', exact: true}).focus();
    await page.keyboard.press('Enter');
  }
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', {name: 'About', level: 1, exact: true})).toBeVisible();
  await expect(page.getByRole('list', {name: 'Notebook cells'})).toBeVisible();
  await expect(page.getByRole('button', {name: /^(Edit a copy|Download|Publish|History|Run)$/})).toHaveCount(
    0
  );
  const title = await page.locator('h1').boundingBox();
  const prose = await page.locator('[data-reader-section] p').first().boundingBox();
  expect(Math.abs(title!.x - prose!.x)).toBeLessThanOrEqual(1);
  await page.goto('/about#privacy');
  await expect(page.locator('#privacy')).toBeInViewport();
  await page.goto('/about#terms');
  await expect(page.locator('#terms')).toBeInViewport();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`About renders its policy headings without JavaScript in ${colorScheme}`, async ({
    browser,
    page,
    baseURL
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      colorScheme,
      viewport: page.viewportSize() ?? undefined
    });
    try {
      const first = await context.newPage();
      await first.goto(`${baseURL}/about`);
      await expect(first.locator('#privacy')).toBeVisible();
      await expect(first.locator('#terms')).toBeVisible();
    } finally {
      await context.close();
    }
  });
}
