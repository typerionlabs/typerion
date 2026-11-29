import {openNotebookText, openSidebar} from './page.fixture.ts';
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
