import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';

/*
 * Constants.
 */

const SOURCE = 'export const value = 1;';
const NOTEBOOK = `---\ntyperion: 1\ntitle: Package pins\n---\n\n\`\`\`ts {#forecast-client}\n${SOURCE}\n\`\`\`\n`;
const PACKAGE = 'd3-format';
const VERSION = '3.1.0';
const CHECK_MS = 60_000;

/*
 * Tests.
 */

test('pins an imported package, flags it once unused, and removes it only by hand', async ({page}) => {
  await routePackages(page);
  await openNotebookText(page, 'dependencies.typerion.md', NOTEBOOK);
  await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
  const button = page.getByRole('button', {name: /^Dependencies/});
  await button.click();
  const panel = page.getByRole('region', {name: 'Dependencies', exact: true});
  const row = panel.getByRole('listitem').filter({hasText: PACKAGE});
  await expect(row).toContainText(VERSION, {timeout: CHECK_MS});
  await expect(row).toContainText('npm · Used in forecast-client');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(button).toBeFocused();
  await rewriteSource(page, SOURCE);
  await expect(button).toHaveAccessibleName('Dependencies, 1 unused', {timeout: CHECK_MS});
  await button.click();
  await expect(row).toContainText('Not imported by any cell');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await expect(button).toHaveAccessibleName('Dependencies, 1 unused', {timeout: CHECK_MS});
  await button.click();
  await row.getByRole('button', {name: `Remove ${PACKAGE}`}).click();
  await expect(row).toHaveCount(0);
  await expect(button).toHaveAccessibleName('Dependencies');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await button.click();
  await expect(panel.getByRole('listitem')).toHaveCount(0);
});

test('lists an unresolved package with its reason and failure count', async ({page}) => {
  await routePackages(page);
  await openNotebookText(page, 'missing.typerion.md', NOTEBOOK);
  await rewriteSource(page, `${SOURCE}\nimport 'no-such-package-for-typerion';`);
  const button = page.getByRole('button', {name: 'Dependencies, 1 failed', exact: true});
  await expect(button).toBeVisible({timeout: CHECK_MS});
  await button.click();
  const row = page.getByRole('region', {name: 'Dependencies', exact: true}).getByRole('listitem');
  await expect(row).toContainText('no-such-package-for-typerion');
  await expect(row).toContainText('Used in forecast-client');
  await expect(row).toContainText("npm has no package for 'no-such-package-for-typerion'.");
  await expect(row.getByRole('button', {name: /^Remove/})).toHaveCount(0);
});

/*
 * Helpers.
 */

/** @sideEffect Replaces the cell through CodeMirror's real input path. */
async function rewriteSource(page: Page, source: string): Promise<void> {
  const editor = page.locator('.cm-content[aria-label="Source of cell forecast-client"]');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
}

/** @sideEffect Answers all package requests locally, including the runtime module. */
async function routePackages(page: Page): Promise<void> {
  await page.route('https://esm.sh/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('no-such-package-for-typerion')) {
      await route.fulfill({status: 404, body: 'Package not found'});
      return;
    }
    const headers = {'access-control-allow-origin': '*', 'access-control-expose-headers': '*'};
    if (route.request().method() === 'HEAD') {
      await route.fulfill({
        status: 200,
        headers: {
          ...headers,
          'x-esm-path': `/${PACKAGE}@${VERSION}/es2022/${PACKAGE}.mjs`,
          'x-typescript-types': `https://esm.sh/${PACKAGE}@${VERSION}/index.d.ts`
        }
      });
      return;
    }
    const body = url.pathname.endsWith('.d.ts')
      ? 'export declare function format(value: string): string;'
      : 'export function format(value) { return value; }';
    await route.fulfill({status: 200, contentType: 'text/javascript', headers, body});
  });
}
