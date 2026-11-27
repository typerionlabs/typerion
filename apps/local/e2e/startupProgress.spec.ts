import {gotoHydrated, waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const SCRIPT_PATTERN = /\.(?:js|ts|tsx)(?:\?|$)/;
const ARTICLE_MODULE = /\/lib\/libraryArticleRpc\.ts/;

/*
 * Tests.
 */

test('New notebook explains its initial wait without moving when it becomes available', async ({page}) => {
  const scripts = Promise.withResolvers<void>();
  await page.route(SCRIPT_PATTERN, async route => {
    await scripts.promise;
    await route.fallback();
  });
  try {
    await page.goto('/', {waitUntil: 'commit'});
    const button = page.getByRole('main').getByRole('button', {name: /^New notebook/});
    await expect(button).toBeDisabled();
    const explanation = button.getByText('Getting ready…', {exact: true});
    await expect(explanation).toBeVisible();
    await expect(button).toHaveAccessibleDescription(await explanation.innerText());
    const before = await button.boundingBox();
    scripts.resolve();
    await waitForHydration(page);
    await expect(button).toBeEnabled();
    await expect(button.getByText('New notebook', {exact: true})).toBeVisible();
    expect(await button.boundingBox()).toEqual(before);
  } finally {
    scripts.resolve();
    await page.unrouteAll({behavior: 'wait'});
  }
});

test('an example announces navigation while the current page stays in place and clears when it opens', async ({
  page
}) => {
  await gotoHydrated(page, '/');
  const article = Promise.withResolvers<void>();
  await page.route(ARTICLE_MODULE, async route => {
    await article.promise;
    await route.fallback();
  });
  try {
    const heading = page.getByRole('heading', {name: 'Typerion', exact: true});
    const before = await heading.boundingBox();
    await page.getByRole('link', {name: 'TypeScript imports', exact: true}).click();
    const progress = page.getByRole('status').filter({hasText: 'Opening page…'});
    await expect(progress).toBeVisible();
    expect(await heading.boundingBox()).toEqual(before);
    article.resolve();
    await expect(page.getByRole('heading', {name: 'TypeScript imports', exact: true})).toBeVisible();
    await expect(progress).toHaveCount(0);
  } finally {
    article.resolve();
    await page.unrouteAll({behavior: 'wait'});
  }
});
