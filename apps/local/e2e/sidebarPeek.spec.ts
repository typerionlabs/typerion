import {createRequire} from 'node:module';

import type {Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const AXE_PATH = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const SIDEBAR = '#notebooks-sidebar';
const HEADER_TOGGLE = '[data-page-bar] [data-sidebar-toggle]';
const PANEL_TOGGLE = `${SIDEBAR} [data-sidebar-toggle]`;
const WIDTHS = [1440, 980];

/*
 * Tests.
 */

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the whole peek overlays the header without moving the page in ${colorScheme}`, async ({page}) => {
    await page.emulateMedia({colorScheme});
    await page.addInitScript(() => localStorage.setItem('typerion:sidebar', 'closed:288'));
    for (const width of WIDTHS) {
      await page.setViewportSize({width, height: 900});
      for (const path of ['/', '/examples/typescript-imports']) {
        await gotoHydrated(page, path);
        await page.evaluate(() => document.fonts.ready);
        await page.mouse.move(width - 1, 450);
        const header = page.locator(HEADER_TOGGLE);
        const button = (await header.boundingBox())!;
        const before = await readPageBoxes(page);
        await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
        await expect(page.locator('html')).toHaveAttribute('data-sidebar-peek', '');
        const panel = page.locator(SIDEBAR);
        await expect.poll(async () => (await panel.boundingBox())?.x).toBe(0);
        expect.soft((await panel.boundingBox())!.y).toBe(0);
        expect.soft((await panel.boundingBox())!.height).toBe(900);
        expect.soft(await page.locator(PANEL_TOGGLE).boundingBox()).toEqual(button);
        expect(await readPageBoxes(page)).toEqual(before);
        await expect(panel.getByRole('link', {name: 'Typerion', exact: true})).toBeVisible();
        await expect(page.getByRole('navigation', {name: 'Your notebooks', exact: true})).toHaveCount(1);
        expect(
          await page.evaluate(
            ({x, y}) => document.elementFromPoint(x, y)?.closest('button')?.closest('nav')?.id,
            {
              x: button.x + button.width / 2,
              y: button.y + button.height / 2
            }
          )
        ).toBe('notebooks-sidebar');
        await expect.poll(() => readTooltipRowOverlap(page)).toBe(false);
        await page.mouse.move(width - 1, 450);
        await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-peek');
        expect(await readPageBoxes(page)).toEqual(before);
        await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
        await expect(page.locator('html')).toHaveAttribute('data-sidebar-peek', '');
        await panel.evaluate(element => {
          for (const animation of element.getAnimations()) {
            animation.pause();
            animation.currentTime = 0;
          }
        });
        expect(await page.locator(PANEL_TOGGLE).boundingBox()).toEqual(button);
        const peek = await panel.boundingBox();
        await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
        await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'open');
        expect(await panel.boundingBox()).toEqual(peek);
        expect(await page.locator(PANEL_TOGGLE).boundingBox()).toEqual(button);
        await page.keyboard.press('ControlOrMeta+b');
        await page.mouse.move(width - 1, 450);
        await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'closed');
        expect(await readPageBoxes(page)).toEqual(before);
      }
    }
  });
}

test('peek dismissal, keyboard order, reduced motion and accessibility stay nonmodal', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.addInitScript(() => localStorage.setItem('typerion:sidebar', 'closed'));
  await gotoHydrated(page, '/');
  await page.clock.install();
  const header = page.locator(HEADER_TOGGLE);
  await header.focus();
  await page.keyboard.press('Tab');
  const next = await page.evaluateHandle(() => document.activeElement);
  const button = (await header.boundingBox())!;
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await expect(page.locator('html')).toHaveAttribute('data-sidebar-peek', '');
  const panel = page.locator(SIDEBAR);
  await expect(panel).toHaveCSS('transition-duration', '0s');
  await expect(panel).toHaveCSS('transform', 'none');
  await page.clock.runFor(2000);
  expect(await readTooltipRowOverlap(page)).toBe(false);
  await page.addScriptTag({path: AXE_PATH});
  const violations = await page.evaluate(async () => {
    // Axe is installed in this document by the script above.
    const axeWindow = window as unknown as {
      axe: {run: (context: Document) => Promise<{violations: {id: string; nodes: {target: string[]}[]}[]}>};
    };
    const {violations} = await axeWindow.axe.run(document);
    return violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}));
  });
  expect(violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-peek');
  await header.focus();
  await page.keyboard.press('Tab');
  expect(await next.evaluate(element => element === document.activeElement)).toBe(true);
  await header.focus();
  await page.clock.runFor(2000);
  await expect(page.getByRole('tooltip', {includeHidden: true})).toContainText('Show sidebar');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'open');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'closed');
});

/*
 * Helpers.
 */

async function readPageBoxes(page: Page) {
  return page
    .locator('main, [data-page-bar], [data-cell]')
    .evaluateAll(elements => elements.map(element => element.getBoundingClientRect().toJSON()));
}

async function readTooltipRowOverlap(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const rows = document.querySelector('#notebooks-sidebar > div:nth-child(2)')?.getBoundingClientRect();
    if (rows === undefined) {
      throw new Error('Sidebar actions did not mount.');
    }
    return [...document.querySelectorAll('[role="tooltip"]')].some(element => {
      const box = element.getBoundingClientRect();
      return box.left < rows.right && box.right > rows.left && box.top < rows.bottom && box.bottom > rows.top;
    });
  });
}
