/*
 * A reader who clicks a front-page card before the page has hydrated lands on that card's page. Their click
 * leaves the front page while its route modules still load. The dev server loads modules without Vite's
 * preload helper, so `vite:preloadError` never fires here: the guard itself is proven in the editor's
 * `leavingPage.test.ts`, and this guards the navigation it serves.
 */

import type {Page} from '@playwright/test';

import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/**
 * A slow phone network's round trip on every script, so
 * the front page is still loading as the reader leaves.
 */
const SCRIPT_DELAY_MS = 800;

/** Each click is a race the guard must win every time, so it runs a few times. */
const ATTEMPTS = 5;

/** How long the page has, after the click, to finish what it had begun, so a late reload would show. */
const SETTLE_MS = 6000;

/** What the router keeps in session storage once it has reloaded for a module that failed to load. */
const RELOAD_KEY_PREFIX = 'tanstack_router_reload';

const SCRIPT_PATTERN = /\.(?:js|ts|tsx)(?:\?|$)/;

/*
 * Tests.
 */

test('a front-page card clicked before the page hydrates opens its page, with no reload', async ({page}) => {
  test.setTimeout(ATTEMPTS * 40_000);
  await page.route(SCRIPT_PATTERN, async route => {
    await new Promise(resolve => setTimeout(resolve, SCRIPT_DELAY_MS));
    await route.fallback();
  });
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    await page.goto('/', {waitUntil: 'commit'});
    const card = page.getByRole('main').getByRole('link').first();
    const target = new URL((await card.getAttribute('href')) ?? '', page.url()).pathname;
    await card.click();
    await page.waitForTimeout(SETTLE_MS);

    expect(new URL(page.url()).pathname, `attempt ${attempt + 1}`).toBe(target);
    expect(await readReloadKeys(page), `attempt ${attempt + 1}`).toEqual([]);
  }
});

/*
 * Helpers.
 */

function readReloadKeys(page: Page): Promise<readonly string[]> {
  return page.evaluate(
    prefix => Object.keys(sessionStorage).filter(key => key.startsWith(prefix)),
    RELOAD_KEY_PREFIX
  );
}
