import {gotoHydrated, openNotebookText, openSidebar} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOK =
  '---\ntyperion: 1\ntitle: Shortcuts\nsummary: ""\n---\n\n```ts {#answer}\nexport const answer = 42;\n```\n';
const PHONE_WIDTH = 320;
const PHONE_HEIGHT = 720;

/*
 * Tests.
 */

test('shortcut help is reachable from the menu, readable on a phone and leaves typing alone', async ({
  page,
  isMobile
}) => {
  if (isMobile) {
    await page.setViewportSize({width: PHONE_WIDTH, height: PHONE_HEIGHT});
  }
  await openNotebookText(page, 'shortcuts.typerion.md', NOTEBOOK);
  const source = page.getByRole('textbox', {name: 'Source of cell answer', exact: true});
  await expect(source).toBeVisible();
  const sidebar = await openSidebar(page);
  const opener = sidebar.getByRole('button', {name: 'Settings', exact: true});
  await opener.click();
  await page.getByRole('menuitem', {name: 'Keyboard shortcuts', exact: true}).click();
  await expect(page.getByRole('menu')).toBeHidden();
  const dialog = page.getByRole('dialog', {name: 'Keyboard shortcuts', exact: true});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', {name: 'Running cells'})).toBeVisible();
  await expect(dialog.getByRole('heading', {name: 'The app'})).toBeVisible();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(
    await dialog.evaluate(element => {
      const viewportWidth = document.documentElement.clientWidth;
      return [...element.querySelectorAll('li')].every(row => {
        const bounds = row.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= viewportWidth && row.scrollWidth <= row.clientWidth;
      });
    })
  ).toBe(true);
  const isMac = await page.evaluate(() => /Mac|iPhone|iPad|iPod/.test(navigator.platform));
  const runCell = dialog.getByRole('listitem').filter({hasText: 'Run cell'});
  await expect(runCell).toContainText(isMac ? '⌘' : 'Ctrl');
  await expect(runCell).not.toContainText(isMac ? 'Ctrl' : '⌘');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  if (isMobile) {
    await page.keyboard.press('Escape');
    await expect(sidebar).toBeHidden();
    await expect(page.getByRole('button', {name: 'Show sidebar', exact: true})).toBeFocused();
  }
  await page.keyboard.type('?');
  await expect(dialog).toBeVisible();
  const close = dialog.getByRole('button', {name: 'Close dialog', exact: true});
  await expect(close).toBeFocused();
  await expect(close).toHaveCSS('outline-style', 'solid');
  expect(
    Number.parseFloat(await close.evaluate(element => getComputedStyle(element).outlineWidth))
  ).toBeGreaterThan(0);
  await expect(page.getByRole('tooltip', {includeHidden: true})).toBeHidden();
  await expect(dialog.getByRole('button', {name: 'Close dialog', exact: true})).toHaveAccessibleName(
    'Close dialog'
  );
  await page.keyboard.press('Escape');
  await expect(
    isMobile ? page.getByRole('button', {name: 'Show sidebar', exact: true}) : opener
  ).toBeFocused();
  await source.click();
  await page.keyboard.type('?');
  await expect(dialog).toBeHidden();
  await expect(source).toContainText('?');
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  await title.click();
  await page.keyboard.type('?');
  await expect(title).toContainText('?');
  await expect(dialog).toBeHidden();
});

for (const title of ['Settings', 'Keyboard shortcuts']) {
  test(`a first ${title} press survives an idle code fetch and paints within its next frame`, async ({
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
        body: `${await response.text()}\n;globalThis.__dialogCodeAvailable = true;`
      });
    });
    await page.addInitScript(dialogTitle => {
      const state = {missedFrames: 0, hasPainted: false};
      Object.assign(window, {dialogFirstOpen: state});
      const tick = (): void => {
        const hasCode = Reflect.get(window, '__dialogCodeAvailable') === true;
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find(
          element => element.querySelector('h2')?.textContent === dialogTitle
        );
        if (hasCode && dialog !== undefined) {
          state.hasPainted = true;
          return;
        }
        if (hasCode) {
          state.missedFrames += 1;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, title);
    await gotoHydrated(page, '/');
    await started.promise;
    if (title === 'Settings') {
      const sidebar = await openSidebar(page);
      const trigger = sidebar.getByRole('button', {name: 'Settings', exact: true});
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await page.getByRole('menuitem', {name: title, exact: true}).click();
    } else {
      await page.keyboard.press('?');
    }
    await expect(page.getByRole('dialog', {name: title, exact: true})).toBeHidden();
    release.resolve();
    const dialog = page.getByRole('dialog', {name: title, exact: true});
    await expect(dialog).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, 'dialogFirstOpen').hasPainted))
      .toBe(true);
    expect(
      await page.evaluate(() => Reflect.get(window, 'dialogFirstOpen').missedFrames)
    ).toBeLessThanOrEqual(1);
    expect(requests.count).toBe(1);
    if (title === 'Settings') {
      await expect(dialog.getByRole('radiogroup', {name: 'Appearance', exact: true})).toBeVisible();
      await expect(dialog.getByRole('switch', {name: 'Vim key bindings', exact: true})).toBeVisible();
    } else {
      await expect(dialog.getByRole('heading', {name: 'The app', exact: true})).toBeVisible();
      await dialog.getByRole('button', {name: 'Close dialog', exact: true}).click();
      await expect(dialog).toBeHidden();
      const nextFrame = page.evaluate(() => {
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
        return promise;
      });
      await page.keyboard.press('?');
      expect(await nextFrame).toBe(true);
    }
  });
}
