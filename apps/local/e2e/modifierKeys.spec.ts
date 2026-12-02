import type {Locator, Page} from '@playwright/test';

import {gotoHydrated, waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type KeyPaint = {readonly text: string; readonly width: number; readonly height: number};
type KeyPaints = Partial<Record<'hint' | 'shortcut' | 'menu', KeyPaint>>;
type PaintWindow = Window & {readonly modifierKeyPaints: KeyPaints};

/*
 * Constants.
 */

const PLATFORMS = [
  {
    name: 'mac',
    platform: 'MacIntel',
    hint: '"macOS"',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36',
    key: '⌘',
    aria: 'Meta+B'
  },
  {
    name: 'windows',
    platform: 'Win32',
    hint: '"Windows"',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36',
    key: 'Ctrl',
    aria: 'Control+B'
  }
] as const;

/*
 * Tests.
 */

for (const platform of PLATFORMS) {
  for (const width of [390, 1440]) {
    test.describe(`${platform.name} at ${width}`, () => {
      test.use({
        viewport: {width, height: 900},
        userAgent: platform.userAgent,
        extraHTTPHeaders: {'Sec-CH-UA-Platform': platform.hint}
      });

      test('saved prose, editor hints and shortcut surfaces keep their first box', async ({page}) => {
        await page.addInitScript(value => {
          Object.defineProperty(navigator, 'platform', {configurable: true, get: () => value});
        }, platform.platform);
        await page.addInitScript(() => {
          const paints: KeyPaints = {};
          Object.assign(window, {modifierKeyPaints: paints});
          const sample = (): void => {
            const hint = [...document.querySelectorAll<HTMLElement>('p:not([aria-hidden])')].find(
              node => node.textContent?.startsWith('Run or ') && node.getClientRects().length > 0
            );
            const dialog = [...document.querySelectorAll('[role="dialog"]')].find(
              node => node.querySelector('h2')?.textContent === 'Keyboard shortcuts'
            );
            const shortcut = [...(dialog?.querySelectorAll<HTMLElement>('span') ?? [])].find(
              node =>
                node.childElementCount === 0 &&
                /^(?:⌘↵|Ctrl\+Enter)$/.test(node.textContent ?? '') &&
                node.getClientRects().length > 0
            );
            const menuItem = [...document.querySelectorAll('[role="menuitem"]')].find(node =>
              node.textContent?.startsWith('Keyboard shortcuts')
            );
            const menuKey = [...(menuItem?.querySelectorAll<HTMLElement>('span') ?? [])].find(
              node =>
                node.childElementCount === 0 && node.textContent === '?' && node.getClientRects().length > 0
            );
            for (const [name, node] of [
              ['hint', hint],
              ['shortcut', shortcut],
              ['menu', menuKey]
            ] as const) {
              if (node === undefined || paints[name] !== undefined) {
                continue;
              }
              const text =
                name === 'hint'
                  ? [...node.querySelectorAll('[data-keyboard]')]
                      .filter(label => getComputedStyle(label).visibility === 'visible')
                      .map(label => label.textContent)
                      .join('')
                  : node.innerText;
              paints[name] = {text, width: node.offsetWidth, height: node.offsetHeight};
            }
            requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
        });
        const hydrationErrors: string[] = [];
        page.on('console', message => {
          if (/hydration|didn't match|server rendered HTML/i.test(message.text())) {
            hydrationErrors.push(message.text());
          }
        });
        const release = Promise.withResolvers<void>();
        await page.route('**/*', async route => {
          if (route.request().resourceType() === 'script') {
            await release.promise;
          }
          await route.fallback();
        });
        try {
          await page.goto('/examples/checkout', {waitUntil: 'commit'});
          const key = page
            .locator('kbd')
            .filter({has: page.locator('[data-modifier-key]')})
            .first();
          await expect(key).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          await expectVisibleKey(key, platform.key);
          const first = await key.boundingBox();
          await expect(page.locator('[data-sidebar-toggle]').first()).toHaveAttribute(
            'aria-keyshortcuts',
            platform.aria
          );
          release.resolve();
          await waitForHydration(page);
          await settlePaint(page);
          expect(await key.boundingBox()).toEqual(first);
          await expectVisibleKey(key, platform.key);
          console.info('modifier first paint', {
            platform: platform.name,
            width,
            surface: 'saved prose',
            first,
            settled: await key.boundingBox()
          });
        } finally {
          release.resolve();
          await page.unrouteAll({behavior: 'wait'});
        }

        await gotoHydrated(page, '/');
        await page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true}).click();
        const hint = page
          .locator('p:not([aria-hidden])')
          .filter({hasText: /^Run or /})
          .first();
        await expect(hint).toBeVisible();
        await expectVisibleKey(hint, platform.key);
        await settlePaint(page);
        const hintFirst = await readFirstPaint(page, 'hint');
        expect(hintFirst.text).toBe(platform.key);
        expect(await readSize(hint)).toEqual({width: hintFirst.width, height: hintFirst.height});
        console.info('modifier first paint', {
          platform: platform.name,
          width,
          surface: 'run hint',
          first: hintFirst,
          settled: await readSize(hint)
        });

        const settings = page.getByRole('button', {name: 'Settings', exact: true});
        if (!(await settings.isVisible())) {
          await page.getByRole('button', {name: 'Show sidebar', exact: true}).click();
        }
        await settings.click();
        const item = page.getByRole('menuitem', {name: 'Keyboard shortcuts', exact: true});
        await expect(item).toBeVisible();
        const menuKey = item.getByText('?', {exact: true});
        await settlePaint(page);
        const menuFirst = await readFirstPaint(page, 'menu');
        expect(menuFirst.text).toBe('?');
        expect(await readSize(menuKey)).toEqual({width: menuFirst.width, height: menuFirst.height});
        console.info('modifier first paint', {
          platform: platform.name,
          width,
          surface: 'menu key',
          first: menuFirst,
          settled: await readSize(menuKey)
        });
        await expect(item).toHaveAttribute('aria-keyshortcuts', '?');
        await item.click();
        const shortcuts = page.getByRole('dialog', {name: 'Keyboard shortcuts', exact: true});
        await expect(shortcuts).toBeVisible();
        const run = shortcuts.getByText(platform.name === 'mac' ? '⌘↵' : 'Ctrl+Enter', {exact: true});
        await expect(run).toBeVisible();
        await settlePaint(page);
        const runFirst = await readFirstPaint(page, 'shortcut');
        expect(runFirst.text).toBe(platform.name === 'mac' ? '⌘↵' : 'Ctrl+Enter');
        expect(await readSize(run)).toEqual({width: runFirst.width, height: runFirst.height});
        console.info('modifier first paint', {
          platform: platform.name,
          width,
          surface: 'shortcuts',
          first: runFirst,
          settled: await readSize(run)
        });
        expect(hydrationErrors).toEqual([]);
      });
    });
  }
}

/*
 * Helpers.
 */

async function expectVisibleKey(surface: Locator, expected: string): Promise<void> {
  const label = await surface.locator('[data-keyboard]').evaluateAll(nodes =>
    nodes
      .filter(node => getComputedStyle(node).visibility === 'visible')
      .map(node => node.textContent)
      .join('')
  );
  expect(label).toBe(expected);
}

/** @sideEffect Waits for two paints without a timer. */
async function settlePaint(page: Page): Promise<void> {
  await page.evaluate(() => {
    const settled = Promise.withResolvers<void>();
    requestAnimationFrame(() => requestAnimationFrame(() => settled.resolve()));
    return settled.promise;
  });
}

async function readSize(element: Locator): Promise<{width: number; height: number}> {
  return element.evaluate(node => {
    if (!(node instanceof HTMLElement)) {
      throw new Error('A keyboard surface must be an HTML element.');
    }
    return {width: node.offsetWidth, height: node.offsetHeight};
  });
}

async function readFirstPaint(page: Page, surface: keyof KeyPaints): Promise<KeyPaint> {
  return page.evaluate(name => {
    // The init script owns this in-process measurement record.
    const state = window as unknown as PaintWindow;
    const paints = state.modifierKeyPaints;
    const paint = paints[name];
    if (paint === undefined) {
      throw new Error(`No first paint was captured for ${name}.`);
    }
    return paint;
  }, surface);
}
