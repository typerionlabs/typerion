import type {Locator} from '@playwright/test';

import {gotoHydrated, waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const SCRIPT_PATTERN = /\.(?:js|ts|tsx)(?:\?|$)/;
const ARTICLE_MODULE = /\/lib\/libraryArticleRpc\.ts/;
const EDIT_PATH = /\/drafts\/[a-z2-7]+\/edit$/;

/*
 * Tests.
 */

test('New notebook and Open keep their first-paint appearance through hydration', async ({
  page,
  isMobile
}) => {
  const scripts = Promise.withResolvers<void>();
  await page.route(SCRIPT_PATTERN, async route => {
    await scripts.promise;
    await route.fallback();
  });
  try {
    await page.goto('/', {waitUntil: 'commit'});
    const main = page.getByRole('main');
    const sidebar = page.getByRole('navigation', {name: 'Your notebooks', exact: true});
    const controls = [
      main.getByRole('button', {name: 'New notebook', exact: true}),
      main.getByRole('button', {name: 'Open…', exact: true}),
      ...(isMobile
        ? []
        : [
            sidebar.getByRole('button', {name: 'New notebook', exact: true}),
            sidebar.getByRole('button', {name: 'Open notebook', exact: true})
          ])
    ];
    for (const control of controls) {
      await expect(control).toBeEnabled();
    }
    await page.evaluate(() => document.fonts.ready);
    const before = await Promise.all(controls.map(readAppearance));
    scripts.resolve();
    await waitForHydration(page);
    await expect.poll(() => Promise.all(controls.map(readAppearance))).toEqual(before);
  } finally {
    scripts.resolve();
    await page.unrouteAll({behavior: 'wait'});
  }
});

for (const placement of ['main', 'sidebar'] as const) {
  test(`an early repeated ${placement} press creates exactly one notebook`, async ({page, isMobile}) => {
    const scripts = Promise.withResolvers<void>();
    await page.route(SCRIPT_PATTERN, async route => {
      await scripts.promise;
      await route.fallback();
    });
    try {
      await page.goto('/', {waitUntil: 'commit'});
      if (placement === 'sidebar' && isMobile) {
        await page.getByRole('button', {name: 'Show sidebar', exact: true}).click();
      }
      const surface =
        placement === 'main'
          ? page.getByRole('main')
          : page.getByRole('navigation', {name: 'Your notebooks', exact: true});
      const button = surface.getByRole('button', {name: 'New notebook', exact: true});
      await button.click();
      await button.click();
      scripts.resolve();
      await expect(page).toHaveURL(EDIT_PATH);
      await expect(page.locator('.cm-content[aria-label="Source of cell cell-1"]')).toBeVisible();
      const count = await page.evaluate(async () => {
        const opened = Promise.withResolvers<IDBDatabase>();
        const opening = indexedDB.open('typerion');
        opening.onsuccess = () => opened.resolve(opening.result);
        opening.onerror = () => opened.reject(opening.error);
        const database = await opened.promise;
        try {
          const counted = Promise.withResolvers<number>();
          const request = database.transaction('drafts').objectStore('drafts').count();
          request.onsuccess = () => counted.resolve(request.result);
          request.onerror = () => counted.reject(request.error);
          return await counted.promise;
        } finally {
          database.close();
        }
      });
      expect(count).toBe(1);
    } finally {
      scripts.resolve();
      await page.unrouteAll({behavior: 'wait'});
    }
  });
}

test('an early cached-row menu press survives the real row and lazy-menu handoff', async ({
  page,
  isMobile
}) => {
  await gotoHydrated(page, '/');
  await page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect(page).toHaveURL(EDIT_PATH);
  const scripts = Promise.withResolvers<void>();
  await page.route(SCRIPT_PATTERN, async route => {
    await scripts.promise;
    await route.fallback();
  });
  try {
    await page.goto('/', {waitUntil: 'commit'});
    if (isMobile) {
      await page.getByRole('button', {name: 'Show sidebar', exact: true}).click();
    }
    const trigger = page.getByRole('button', {name: 'More for Untitled', exact: true});
    await expect(trigger).toBeEnabled();
    await trigger.click();
    await trigger.click();
    scripts.resolve();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByRole('menuitem', {name: 'Delete…', exact: true})).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(1);
  } finally {
    scripts.resolve();
    await page.unrouteAll({behavior: 'wait'});
  }
});

test('a prepared page opens without ever showing Loading…', async ({page}) => {
  await gotoHydrated(page, '/');
  const example = page.getByRole('link', {name: 'TypeScript imports', exact: true});
  const href = await example.getAttribute('href');
  await page.evaluate(async href => {
    const router = (
      window as Window & {
        __TSR_ROUTER__: {preloadRoute: (options: {to: string}) => Promise<unknown>};
      }
    ).__TSR_ROUTER__;
    if (href === null) {
      throw new Error('The example has no destination.');
    }
    await router.preloadRoute({to: href});
    const observation = {wasShown: false};
    Object.assign(window, {loadingObservation: observation});
    new MutationObserver(() => {
      if (document.querySelector('[role=status][aria-label="Loading…"]')?.textContent?.includes('Loading…')) {
        observation.wasShown = true;
      }
    }).observe(document.body, {childList: true, subtree: true, characterData: true});
  }, href);
  await example.click();
  await expect(page.getByRole('heading', {name: 'TypeScript imports', exact: true})).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (
          window as unknown as Window & {
            loadingObservation: {wasShown: boolean};
          }
        ).loadingObservation.wasShown
    )
  ).toBe(false);
});

test(
  'slow navigation delays Loading… and holds it long enough to avoid a blink',
  {tag: '@timing'},
  async ({page}) => {
    await gotoHydrated(page, '/');
    const theme = page.getByRole('button', {name: /^(?:Dark|Light|System) mode$/});
    const themeBox = await theme.boundingBox();
    const article = Promise.withResolvers<void>();
    await page.route(ARTICLE_MODULE, async route => {
      await article.promise;
      await route.fallback();
    });
    await page.evaluate(() => {
      const times = {started: 0, shown: 0, hidden: 0};
      Object.assign(window, {navigationTimes: times});
      document.addEventListener(
        'click',
        () => {
          times.started = performance.now();
        },
        {once: true}
      );
      new MutationObserver(() => {
        const status = document.querySelector('[role=status][aria-label="Loading…"]');
        if (status?.textContent?.includes('Loading…') && times.shown === 0) {
          times.shown = performance.now();
        }
        if (status === null && times.shown !== 0 && times.hidden === 0) {
          times.hidden = performance.now();
        }
      }).observe(document.body, {childList: true, subtree: true, characterData: true});
    });
    try {
      await page.getByRole('link', {name: 'TypeScript imports', exact: true}).click();
      const progress = page.getByRole('status', {name: 'Loading…', exact: true});
      await expect(progress).toBeVisible();
      await expect(progress).toHaveCSS('position', 'fixed');
      await expect(progress).toHaveAttribute('aria-live', 'polite');
      expect(await theme.boundingBox()).toEqual(themeBox);
      article.resolve();
      await expect(page.getByRole('heading', {name: 'TypeScript imports', exact: true})).toBeVisible();
      await expect(progress).toHaveCount(0);
      const times = await page.evaluate(
        () =>
          (
            window as unknown as Window & {
              navigationTimes: {started: number; shown: number; hidden: number};
            }
          ).navigationTimes
      );
      expect(times.shown - times.started).toBeGreaterThanOrEqual(400);
      expect(times.hidden - times.shown).toBeGreaterThanOrEqual(350);
    } finally {
      article.resolve();
      await page.unrouteAll({behavior: 'wait'});
    }
  }
);

/*
 * Helpers.
 */

/** Reads the visible control, including the native file input's button-shaped label. */
async function readAppearance(control: Locator) {
  return control.evaluate(element => {
    const face = element.closest('label') ?? element;
    const box = face.getBoundingClientRect();
    const style = getComputedStyle(face);
    return {
      text: face.textContent,
      color: style.color,
      background: style.backgroundColor,
      opacity: style.opacity,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height
    };
  });
}
