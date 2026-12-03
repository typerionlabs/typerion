import type {Locator, Page} from '@playwright/test';

import {openNotebookText, waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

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
  await openDependencies(page, /^Dependencies/);
  const panel = readPanel(page);
  const row = panel.getByRole('listitem').filter({hasText: PACKAGE});
  await expect(row).toContainText(VERSION, {timeout: CHECK_MS});
  await expect(row).toContainText('Used in forecast-client');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(readOpener(page)).toBeFocused();
  await rewriteSource(page, SOURCE);
  await expectDependenciesName(page, 'Dependencies, 1 unused');
  await openDependencies(page, 'Dependencies, 1 unused');
  await expect(row).toContainText('Not imported by any cell');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await expectDependenciesName(page, 'Dependencies, 1 unused');
  await openDependencies(page, 'Dependencies, 1 unused');
  await row.getByRole('button', {name: `Remove ${PACKAGE}`}).click();
  await expect(row).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expectDependenciesName(page, 'Dependencies');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await openDependencies(page, 'Dependencies');
  await expect(panel.getByRole('listitem')).toHaveCount(0);
});

test('lists imported notebooks and constants with where each comes from, and opens a library notebook', async ({
  page
}) => {
  await routePackages(page);
  await openNotebookText(page, 'nodes.typerion.md', NOTEBOOK);
  await rewriteSource(
    page,
    "import {computeGlowColor} from 'typerion:examples/stars';\nimport {GOLDEN_RATIO} from 'typerion:constants/math';\nexport const value = [computeGlowColor, GOLDEN_RATIO];"
  );
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible({
    timeout: CHECK_MS
  });
  await openDependencies(page, /^Dependencies/);
  const notebooks = readPanel(page).getByRole('list', {name: 'Notebooks and constants'});
  const row = (name: string) => notebooks.getByRole('listitem').filter({hasText: new RegExp(`^${name}`)});

  await expect(row('examples/stars')).toContainText('From the library');
  await expect(row('examples/stars')).toContainText(
    'Notebook, The colors of stars · Used in forecast-client'
  );
  await expect(row('examples/stars').getByRole('link', {name: 'Open examples/stars'})).toHaveAttribute(
    'href',
    '/examples/stars'
  );
  await expect(row('constants/math')).toContainText('Comes with Typerion');
  await expect(row('constants/math').getByRole('link', {name: 'Open constants/math'})).toHaveAttribute(
    'href',
    '/constants/math'
  );
});

test('lists an unresolved package with its reason and failure count', async ({page}) => {
  await routePackages(page);
  await openNotebookText(page, 'missing.typerion.md', NOTEBOOK);
  await rewriteSource(page, `${SOURCE}\nimport 'no-such-package-for-typerion';`);
  await expectDependenciesName(page, 'Dependencies, 1 failed');
  await openDependencies(page, 'Dependencies, 1 failed');
  const row = readPanel(page).getByRole('listitem');
  await expect(row).toContainText('no-such-package-for-typerion');
  await expect(row).toContainText('Used in forecast-client');
  await expect(row).toContainText("npm has no package for 'no-such-package-for-typerion'.");
  await expect(row.getByRole('button', {name: /^Remove/})).toHaveCount(0);
});

test('applies a selected version after checking it and preserves it on reload', async ({page}) => {
  await routePackages(page);
  await openNotebookText(page, 'versions.typerion.md', NOTEBOOK);
  await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
  await openDependencies(page, /^Dependencies/);
  const row = readPanel(page).getByRole('listitem').filter({hasText: PACKAGE});
  const pinned = row.getByRole('combobox', {name: `${PACKAGE}, pinned to ${VERSION}. Change version`});
  await pinned.focus();
  await pinned.press('Enter');
  await expect(pinned.locator('option[value="3.0.0"]')).toBeAttached();
  const before = await row.boundingBox();
  await pinned.selectOption('3.0.0');
  await expect(row.getByRole('combobox', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})).toBeVisible({
    timeout: CHECK_MS
  });
  expect(await row.boundingBox()).toEqual(before);
  await expect(row.getByRole('button', {name: /^Use /})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await openDependencies(page, /^Dependencies/);
  await expect(
    row.getByRole('combobox', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})
  ).toBeVisible();
});

test('a version check cannot overwrite edits made while its package is loading', async ({page}) => {
  await routePackages(page);
  await openNotebookText(page, 'concurrent-version.typerion.md', NOTEBOOK);
  await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
  await openDependencies(page, /^Dependencies/);
  const pinned = readPanel(page).getByRole('combobox', {
    name: `${PACKAGE}, pinned to ${VERSION}. Change version`
  });
  await pinned.focus();
  await pinned.press('Enter');
  await expect(pinned.locator('option[value="3.0.0"]')).toBeAttached();
  const edit = {hasChanged: false};
  await page.route('https://esm.sh/**', async route => {
    if (!edit.hasChanged && route.request().url().includes(`${PACKAGE}@3.0.0`)) {
      edit.hasChanged = true;
      if (checkIsPhone()) {
        await page.keyboard.press('Escape');
      }
      await page.getByRole('textbox', {name: 'Title', exact: true}).fill('Changed during the version check');
    }
    await route.fallback();
  });
  await pinned.selectOption('3.0.0');
  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue(
    'Changed during the version check'
  );
  if (checkIsPhone()) {
    await openDependencies(page, /^Dependencies/);
  } else {
    await expect(
      readPanel(page).getByText('The notebook changed. Choose the version again to check it.')
    ).toBeVisible({timeout: CHECK_MS});
  }
  await expect(pinned).toHaveValue(VERSION);
});

test('pins a TypeScript package before any import, and the later import keeps the chosen version', async ({
  page
}) => {
  await routePackages(page);
  await openNotebookText(page, 'manual.typerion.md', NOTEBOOK);
  await openDependencies(page, 'Dependencies');
  const panel = readPanel(page);
  await panel.getByRole('button', {name: 'Add a TypeScript package'}).click();
  const form = panel.getByRole('form', {name: 'Add a package'});
  await form.getByLabel('Name', {exact: true}).fill(PACKAGE);
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await form.getByLabel('Version', {exact: true}).selectOption('3.0.0');
  const row = panel.getByRole('listitem').filter({hasText: PACKAGE});
  await expect(row).toHaveCount(0);
  await form.getByRole('button', {name: `Pin ${PACKAGE}`}).click();
  await expect(row).toContainText('Not imported by any cell');
  await expect(
    row.getByRole('combobox', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
  await expectDependenciesName(page, 'Dependencies');
  await openDependencies(page, 'Dependencies');
  await expect(row).toContainText('Used in forecast-client', {timeout: CHECK_MS});
  await expect(
    row.getByRole('combobox', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await openDependencies(page, 'Dependencies');
  await expect(
    row.getByRole('combobox', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})
  ).toBeVisible();
});

test('finds the webR build of an R package without starting R and refuses a built-in or missing package', async ({
  page
}) => {
  // A notebook shows R's section once it has an R cell or an R pin, and a pin needs no R to start.
  const pinned = NOTEBOOK.replace(/\n$/, '\n\n```toml {.lock}\n[cran]\ncli = "3.6.5"\n```\n');
  await openNotebookText(page, 'r-manual.typerion.md', pinned);
  await openDependencies(page, 'Dependencies, 1 unused');
  const panel = readPanel(page);
  const add = panel.getByRole('button', {name: 'Add an R package'});
  await add.click();
  const form = panel.getByRole('form', {name: 'Add a package'});
  await form.getByLabel('Name', {exact: true}).fill('stats');
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(form.getByRole('button', {name: /^Pin /})).toHaveCount(0);
  await form.getByLabel('Name', {exact: true}).fill('noSuchPackage');
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await expect(form.getByRole('alert')).toBeVisible();
  await form.getByLabel('Name', {exact: true}).fill('glue');
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await form.getByRole('button', {name: 'Pin glue'}).click();
  const row = panel.getByRole('listitem').filter({hasText: 'glue'});
  await expect(row).toContainText('1.8.1');
  await expect(row).toContainText('Not imported by any cell');
  await expect(add).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await openDependencies(page, 'Dependencies, 2 unused');
  await expect(row).toContainText('1.8.1');
});

test('shows the pinned version in an import hover and opens that package chooser without changing it', async ({
  page
}) => {
  await routePackages(page);
  await openNotebookText(page, 'hover.typerion.md', NOTEBOOK);
  await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
  await openDependencies(page, /^Dependencies/);
  const panel = readPanel(page);
  const pinned = panel.getByRole('combobox', {name: `${PACKAGE}, pinned to ${VERSION}. Change version`});
  await expect(pinned).toBeVisible({timeout: CHECK_MS});
  await page.keyboard.press('Escape');
  const literal = page.locator('.cm-content .cm-line').getByText(`'${PACKAGE}'`, {exact: true});
  if (checkIsPhone()) {
    await literal.dblclick();
  } else {
    await literal.hover();
  }
  const docs = page.getByRole('region', {name: 'Documentation', exact: true});
  await expect(docs).toContainText(`${PACKAGE} ${VERSION}, pinned`);
  await docs.getByRole('button', {name: 'Change version…', exact: true}).click();
  await expect(pinned).toBeVisible();
  await expect(pinned).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cm-content[aria-label="Source of cell forecast-client"]')).toBeFocused();
  await openDependencies(page, /^Dependencies/);
  await expect(pinned).toBeVisible();
  await expect(pinned).not.toHaveAttribute('aria-busy');
});

/*
 * Helpers.
 */

/** The panel beside the page, which a narrow screen shows as a sheet over it. */
function readPanel(page: Page): Locator {
  return page
    .getByRole('region', {name: 'Dependencies', exact: true})
    .or(page.getByRole('dialog', {name: 'Dependencies', exact: true}));
}

function checkIsPhone(): boolean {
  return test.info().project.use.isMobile === true;
}

/** What a reader presses to reach Dependencies: its own button, or a phone's one menu of actions. */
function readOpener(page: Page): Locator {
  return checkIsPhone()
    ? page.getByRole('button', {name: 'More actions', exact: true})
    : page.getByRole('button', {name: /^Dependencies/});
}

/** @sideEffect Opens the panel from the control named `name`, through a phone's menu when folded. */
async function openDependencies(page: Page, name: string | RegExp): Promise<void> {
  await waitForHydration(page);
  if (!checkIsPhone()) {
    await page.getByRole('button', {name, exact: true}).click();
    return;
  }
  await readOpener(page).click();
  await page.getByRole('menuitem', {name, exact: true}).click();
}

/** @sideEffect Waits for the control to be named `name`, opening and closing a phone's menu to read it. */
async function expectDependenciesName(page: Page, name: string): Promise<void> {
  if (!checkIsPhone()) {
    await expect(readOpener(page)).toHaveAccessibleName(name, {timeout: CHECK_MS});
    return;
  }
  await expect(async () => {
    await readOpener(page).click();
    const item = page.getByRole('menuitem', {name, exact: true});
    const isNamed = await item.isVisible();
    await page.keyboard.press('Escape');
    expect(isNamed).toBe(true);
  }).toPass({timeout: CHECK_MS});
}

/** @sideEffect Replaces the cell through CodeMirror's real input path. */
async function rewriteSource(page: Page, source: string): Promise<void> {
  const editor = page.locator('.cm-content[aria-label="Source of cell forecast-client"]');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
}

/** @sideEffect Supplies contrasting module types to exercise candidate-version checks. */
async function routePackages(page: Page): Promise<void> {
  await page.route('https://esm.sh/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('no-such-package-for-typerion')) {
      await route.fulfill({status: 404, body: 'Package not found'});
      return;
    }
    const headers = {'access-control-allow-origin': '*', 'access-control-expose-headers': '*'};
    const version = /d3-format@([^/]+)/.exec(url.pathname)?.[1] ?? VERSION;
    if (route.request().method() === 'HEAD') {
      await route.fulfill({
        status: 200,
        headers: {
          ...headers,
          'x-esm-path': `/${PACKAGE}@${version}/es2022/${PACKAGE}.mjs`,
          'x-typescript-types': `https://esm.sh/${PACKAGE}@${version}/index.d.ts`
        }
      });
      return;
    }
    const body = url.pathname.endsWith('.d.ts')
      ? `export declare function format(value: ${version === '2.0.0' ? 'number' : 'string'}): string;`
      : 'export function format(value) { return value; }';
    await route.fulfill({status: 200, contentType: 'text/javascript', headers, body});
  });
}
