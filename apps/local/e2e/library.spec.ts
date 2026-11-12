import {expect, test} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';

/*
 * Constants.
 */

const STARS_PATH = '/examples/stars';

const STARS_TITLE = 'The colors of stars';

/** Words from the article's first paragraph, which only its prepared text holds. */
const STARS_OPENING = 'On a clear winter night, look at Orion.';

/** How long a library article's server preparation may take the first time, compile tools included. */
const PREPARE_MS = 60_000;

/** How long one view may take to run and draw, its language's runtime loading included. */
const DRAW_MS = 60_000;

/*
 * Tests.
 */

test("a library article's text is in the page the server sends, before any code runs", async ({request}) => {
  const response = await request.get(STARS_PATH, {timeout: PREPARE_MS});

  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain(`<title>${STARS_TITLE} · Typerion</title>`);
  expect(html).toContain(STARS_OPENING);
});

test('every view in every library article runs and draws', async ({page}) => {
  await gotoHydrated(page, '/');
  const cards = page.getByRole('main').getByRole('link');
  const paths = await cards.evaluateAll(links =>
    links.map(link => new URL((link as HTMLAnchorElement).href).pathname)
  );
  expect(paths).toContain(STARS_PATH);
  test.setTimeout(paths.length * (PREPARE_MS + DRAW_MS));

  const drawn = [];
  for (const path of paths) {
    // Scrolling before the page takes over is undone by the router's own scroll restoration.
    await gotoHydrated(page, path);
    const views = await page.locator('iframe[title^="View of cell "]').all();
    for (const view of views) {
      await view.scrollIntoViewIfNeeded();
      // A view that reported its height has drawn.
      await expect
        .poll(() => view.evaluate(frame => frame.style.getPropertyValue('--view-height')), {timeout: DRAW_MS})
        .not.toBe('');
    }
    await expect(page.getByText('Loading the view…')).toHaveCount(0);
    drawn.push(...views);
  }
  expect(drawn.length).toBeGreaterThan(0);
});

test('a front-page card opens its article, and Edit a copy opens a draft of it', async ({page, isMobile}) => {
  await gotoHydrated(page, '/');
  await page.getByRole('main').getByRole('link', {name: STARS_TITLE}).click();

  await expect(page).toHaveURL(STARS_PATH, {timeout: PREPARE_MS});
  await expect(page.getByText(STARS_OPENING)).toBeVisible();
  // A phone's page bar folds its actions into one menu.
  if (isMobile) {
    await page.getByRole('button', {name: 'More actions'}).click();
    await page.getByRole('menuitem', {name: 'Edit a copy'}).click();
  } else {
    await page.getByRole('button', {name: 'Edit a copy'}).click();
  }

  await expect(page).toHaveURL(/\/drafts\/[^/]+\/edit$/);
  await expect(page.getByRole('textbox', {name: 'Title'})).toHaveValue(`Copy of ${STARS_TITLE}`);
});

test('a constants set shows its values and the sources they rest on', async ({page}) => {
  await gotoHydrated(page, '/math/constants');

  const constants = page.getByRole('list', {name: 'Constants'});
  await expect(constants.getByRole('listitem').first()).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Sources'})).toBeVisible();
});

test("an article's old editor address moves to it for good, and an address the library lacks isn't there", async ({
  request
}) => {
  const moved = await request.get(`${STARS_PATH}/edit`, {maxRedirects: 0});
  expect(moved.status()).toBe(308);
  expect(new URL(moved.headers().location ?? '', 'http://app').pathname).toBe(STARS_PATH);

  const missing = await request.get('/examples/not-in-the-library');
  expect(missing.status()).toBe(404);
});
