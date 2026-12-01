import type {Page} from '@playwright/test';

import {gotoHydrated, openSidebar} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

for (const title of ['Settings', 'Keyboard shortcuts']) {
  test(`a first ${title} press survives an idle code fetch and paints as soon as its code is there`, async ({
    page
  }) => {
    const chunk = title === 'Settings' ? 'SettingsDialog' : 'ShortcutsDialog';
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const requests = {count: 0};
    await page.route(`**/assets/${chunk}-*.js`, async route => {
      requests.count += 1;
      const response = await route.fetch();
      started.resolve();
      await release.promise;
      await route.fulfill({
        response,
        body: `${await response.text()}\n;globalThis.hearDialogCode();`
      });
    });
    // The browser runs an idle callback only once nothing else is queued, so a dialog drawn as soon as
    // its code is there is in place by then, however slow the machine. Frames keep coming meanwhile,
    // since a throttled browser can hold idle callbacks on a page that draws nothing.
    await page.addInitScript(dialogTitle => {
      const state: {isShownBeforeIdle?: boolean} = {};
      const keepDrawing = (): void => {
        if (state.isShownBeforeIdle === undefined) {
          requestAnimationFrame(keepDrawing);
        }
      };
      Object.assign(window, {
        dialogFirstOpen: state,
        hearDialogCode: () => {
          requestAnimationFrame(keepDrawing);
          requestIdleCallback(() => {
            state.isShownBeforeIdle = [...document.querySelectorAll('[role="dialog"]')].some(
              element => element.querySelector('h2')?.textContent === dialogTitle
            );
          });
        }
      });
    }, title);
    await gotoHydrated(page, '/');
    await started.promise;
    if (title === 'Settings') {
      const sidebar = await openSidebar(page);
      const trigger = sidebar.getByRole('button', {name: 'Settings', exact: true});
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await page.getByRole('menuitem', {name: title, exact: true}).click();
      // A menu item asks for its dialog two frames later, once the menu has handed focus back, so the
      // dialog waits only on its code from here.
      await waitTwoFrames(page);
    } else {
      await page.keyboard.press('?');
    }
    await expect(page.getByRole('dialog', {name: title, exact: true})).toBeHidden();
    release.resolve();
    const dialog = page.getByRole('dialog', {name: title, exact: true});
    await expect(dialog).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, 'dialogFirstOpen').isShownBeforeIdle))
      .not.toBeUndefined();
    expect(await page.evaluate(() => Reflect.get(window, 'dialogFirstOpen').isShownBeforeIdle)).toBe(true);
    expect(requests.count).toBe(1);
    if (title === 'Settings') {
      await expect(dialog.getByRole('radiogroup', {name: 'Appearance', exact: true})).toBeVisible();
      await expect(dialog.getByRole('switch', {name: 'Vim key bindings', exact: true})).toBeVisible();
    } else {
      await expect(dialog.getByRole('heading', {name: 'The app', exact: true})).toBeVisible();
      await dialog.getByRole('button', {name: 'Close dialog', exact: true}).click();
      await expect(dialog).toBeHidden();
      // The listener is in place before the key goes out, since an evaluation and a key press race.
      await page.evaluate(() => {
        const {promise, resolve} = Promise.withResolvers<boolean>();
        document.addEventListener(
          'keydown',
          () => {
            requestAnimationFrame(() => {
              resolve(
                [...document.querySelectorAll('[role="dialog"]')].some(
                  element => element.querySelector('h2')?.textContent === 'Keyboard shortcuts'
                )
              );
            });
          },
          {once: true, capture: true}
        );
        Object.assign(window, {shortcutsNextFrame: promise});
      });
      await page.keyboard.press('?');
      expect(await page.evaluate(() => Reflect.get(window, 'shortcutsNextFrame'))).toBe(true);
    }
  });
}

/*
 * Helpers.
 */

/** Resolves after two animation frames, behind any frame callbacks the page already asked for. */
async function waitTwoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
}
