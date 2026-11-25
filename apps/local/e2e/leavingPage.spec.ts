/*
 * A reader who clicks a front-page card before the page has hydrated lands on that card's page. Their click
 * leaves the front page while its route modules still load. The dev server loads modules without Vite's
 * preload helper, so `vite:preloadError` never fires here: the guard itself is proven in the editor's
 * `leavingPage.test.ts`, and this guards the navigation it serves.
 */

import type {Page, Route} from '@playwright/test';

import {waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** Each click is a race the guard must win every time, so it runs a few times. */
const ATTEMPTS = 5;

/** What the router keeps in session storage once it has reloaded for a module that failed to load. */
const RELOAD_KEY_PREFIX = 'tanstack_router_reload';

const SCRIPT_PATTERN = /\.(?:js|ts|tsx)(?:\?|$)/;

/*
 * Tests.
 */

test('a front-page card clicked before the page hydrates opens its page, with no reload', async ({page}) => {
  test.setTimeout(ATTEMPTS * 40_000);
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const scripts = Promise.withResolvers<void>();
    const hold = async (route: Route): Promise<void> => {
      await scripts.promise;
      await route.fallback();
    };
    await page.route(SCRIPT_PATTERN, hold);
    try {
      await page.goto('/', {waitUntil: 'commit'});
      const card = page.getByRole('main').getByRole('link').first();
      const target = new URL((await card.getAttribute('href')) ?? '', page.url()).pathname;
      await card.click({noWaitAfter: true});
      await page.waitForURL(url => url.pathname === target, {waitUntil: 'commit'});
    } finally {
      scripts.resolve();
      await page.unrouteAll({behavior: 'wait'});
    }
    await page.waitForLoadState('load');
    await waitForHydration(page);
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
