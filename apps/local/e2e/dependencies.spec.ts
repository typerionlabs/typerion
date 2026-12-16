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
const CONTEXT_PARAGRAPHS = 30;
const PHONE_WIDTHS_PX = [360, 390];
const PHONE_HEIGHT_PX = 844;

/*
 * Tests.
 */

test('pins an imported package, flags it once unused, and removes it only by hand', async ({page}) => {
  await routePackages(page);
  const distantCell = NOTEBOOK.replace(
    '```ts',
    `${'Context before this cell.\n\n'.repeat(CONTEXT_PARAGRAPHS)}\`\`\`ts`
  );
  await openNotebookText(page, 'dependencies.typerion.md', distantCell);
  await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
  await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}));
  await expect(page.getByRole('article', {name: 'Cell forecast-client', exact: true})).not.toBeInViewport();
  await openDependencies(page, /^Dependencies/);
  const panel = readPanel(page);
  const row = panel.getByRole('listitem').filter({hasText: PACKAGE});
  await expect(row).toContainText(VERSION, {timeout: CHECK_MS});
  await expect(row).toContainText('Used in forecast-client');
  const cellLink = row.getByRole('link', {name: 'forecast-client', exact: true});
  await expect(cellLink.locator('code')).toHaveText('forecast-client');
  await cellLink.click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/#cell-forecast-client$/);
  await expect(page.getByRole('article', {name: 'Cell forecast-client', exact: true})).toBeInViewport();
  await openDependencies(page, /^Dependencies/);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(readOpener(page)).toBeFocused();
  await rewriteSource(page, SOURCE);
  await expectDependenciesName(page, 'Dependencies, 1 unused');
  await openDependencies(page, 'Dependencies, 1 unused');
  await expect(row).toContainText('Not imported by any cell');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
  await page.reload();
  await expectDependenciesName(page, 'Dependencies, 1 unused');
  await openDependencies(page, 'Dependencies, 1 unused');
  await row.getByRole('button', {name: `Remove ${PACKAGE}`}).click();
  await expect(row).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expectDependenciesName(page, 'Dependencies');
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
  await page.reload();
  await openDependencies(page, 'Dependencies');
  await expect(panel.getByRole('listitem')).toHaveCount(0);
});

test.describe('pending notebook tools', () => {
  test.use({hasTouch: true});
  for (const width of PHONE_WIDTHS_PX) {
    test(`the pending header waits for its tools before accepting a tap at ${width}px`, async ({page}) => {
      await page.setViewportSize({width, height: PHONE_HEIGHT_PX});
      await openNotebookText(page, 'pending-tools.typerion.md', NOTEBOOK);
      await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toBeVisible();
      await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
      const held = Promise.withResolvers<void>();
      const requested = Promise.withResolvers<void>();
      await page.route(/\/DraftPage(?:\.tsx|-[^/]+\.js)(?:\?|$)/, async route => {
        requested.resolve();
        await held.promise;
        await route.fallback();
      });
      try {
        await page.reload({waitUntil: 'commit'});
        await requested.promise;
        await expect(page.locator('[data-pending-cells]')).toBeAttached();
        const opener = page.getByRole('button', {name: 'More actions', exact: true});
        expect(await opener.isEnabled()).toBe(false);
        held.resolve();
        await expect(opener).toBeEnabled();
        await opener.tap();
        await page.getByRole('menuitem', {name: 'Dependencies', exact: true}).click();
        await expect(readPanel(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await opener.tap();
        await page.getByRole('menuitem', {name: 'History', exact: true}).click();
        await expect(page.getByRole('dialog', {name: 'History', exact: true})).toBeVisible();
      } finally {
        held.resolve();
      }
    });
  }
});

test('lists imported notebooks and constants with their cell links and notebook titles', async ({page}) => {
  await routePackages(page);
  await openNotebookText(page, 'nodes.typerion.md', NOTEBOOK);
  await rewriteSource(
    page,
    "import {computeGlowColor} from 'typerion:examples/stars';\nimport {GOLDEN_RATIO} from 'typerion:constants/math';\nexport const value = [computeGlowColor, GOLDEN_RATIO];"
  );
  await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible({
    timeout: CHECK_MS
  });
  await openDependencies(page, /^Dependencies/);
  const notebooks = readPanel(page).getByRole('list', {name: 'Notebooks and constants'});
  const row = (name: string) => notebooks.getByRole('listitem').filter({hasText: new RegExp(`^${name}`)});

  await expect(row('examples/stars')).toContainText('The colors of stars');
  await expect(
    row('examples/stars').getByRole('link', {name: 'forecast-client', exact: true})
  ).toHaveAttribute('href', '#cell-forecast-client');
  await expect(row('examples/stars').getByRole('link', {name: 'Open examples/stars'})).toHaveAttribute(
    'href',
    '/examples/stars'
  );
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
  const pinned = row.getByRole('button', {name: `${PACKAGE}, pinned to ${VERSION}. Change version`});
  await pinned.focus();
  await pinned.press('Enter');
  await expect(page.getByRole('menuitem', {name: '3.0.0', exact: true})).toBeVisible();
  const before = await row.boundingBox();
  await page.getByRole('menuitem', {name: '3.0.0', exact: true}).click();
  await expect(row.getByRole('button', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})).toBeVisible({
    timeout: CHECK_MS
  });
  expect(await row.boundingBox()).toEqual(before);
  await expect(row.getByRole('button', {name: /^Use /})).toHaveCount(0);
  await expect(page.getByText(`Pinned ${PACKAGE} 3.0.0.`, {exact: true}).first()).toBeAttached({
    timeout: CHECK_MS
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
  await page.reload();
  await openDependencies(page, /^Dependencies/);
  await expect(row.getByRole('button', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})).toBeVisible();
});

test('a version check cannot overwrite edits made while its package is loading', async ({page}) => {
  await routePackages(page);
  await openNotebookText(page, 'concurrent-version.typerion.md', NOTEBOOK);
  await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
  await openDependencies(page, /^Dependencies/);
  const pinned = readPanel(page).getByRole('button', {
    name: `${PACKAGE}, pinned to ${VERSION}. Change version`
  });
  await pinned.focus();
  await pinned.press('Enter');
  await expect(page.getByRole('menuitem', {name: '3.0.0', exact: true})).toBeVisible();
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
  await page.getByRole('menuitem', {name: '3.0.0', exact: true}).click();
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
  await expect(pinned).toHaveText(VERSION);
});

test('pins a TypeScript package before any import, and the later import keeps the chosen version', async ({
  page
}) => {
  await routePackages(page);
  await openNotebookText(page, 'manual.typerion.md', NOTEBOOK);
  await openDependencies(page, 'Dependencies');
  const panel = readPanel(page);
  await panel.getByRole('button', {name: 'Add a TypeScript package'}).click();
  const form = await readReadyAddForm(page);
  await form.getByLabel('Name', {exact: true}).fill(PACKAGE);
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await form.getByLabel('Version', {exact: true}).selectOption('3.0.0');
  const row = panel.getByRole('listitem').filter({hasText: PACKAGE});
  await expect(row).toHaveCount(0);
  await form.getByRole('button', {name: `Pin ${PACKAGE}`}).click();
  await expect(row).toContainText('Not imported by any cell');
  await expect(row.getByRole('button', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})).toBeVisible();
  await page.keyboard.press('Escape');
  await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
  await expectDependenciesName(page, 'Dependencies');
  await openDependencies(page, 'Dependencies');
  await expect(row).toContainText('Used in forecast-client', {timeout: CHECK_MS});
  await expect(row.getByRole('button', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
  await page.reload();
  await openDependencies(page, 'Dependencies');
  await expect(row.getByRole('button', {name: `${PACKAGE}, pinned to 3.0.0. Change version`})).toBeVisible();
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
  const form = await readReadyAddForm(page);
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
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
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
  const pinned = panel.getByRole('button', {name: `${PACKAGE}, pinned to ${VERSION}. Change version`});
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
  await expect(pinned).not.toHaveAttribute('aria-busy', 'true');
});

test('a cold press paints the pinned menu and loading in its first frame, then keeps its viewport and cache', async ({
  page
}) => {
  await routePackages(page);
  const release = Promise.withResolvers<void>();
  const requests = {count: 0};
  await page.route('https://data.jsdelivr.com/**', async route => {
    requests.count += 1;
    await release.promise;
    await route.fulfill({json: {versions: [{version: VERSION}, {version: '3.0.0'}]}});
  });
  await openNotebookText(
    page,
    'cold.typerion.md',
    `${NOTEBOOK}\n\`\`\`toml {.lock}\n[npm]\n"${PACKAGE}" = "${VERSION}"\n\`\`\`\n`
  );
  await openDependencies(page, /^Dependencies/);
  const trigger = readPanel(page).getByRole('button', {
    name: `${PACKAGE}, pinned to ${VERSION}. Change version`
  });
  await trigger.focus();
  expect(requests.count).toBe(0);
  // A tap opens the menu on its `click`, which can land a frame after its `pointerup`.
  await page.evaluate(() => {
    const firstFrame = Promise.withResolvers();
    Reflect.set(window, 'versionFirstFrame', firstFrame.promise);
    document.addEventListener(
      'click',
      () => {
        requestAnimationFrame(() => {
          const menu = document.querySelector('[role="menu"]');
          const spinner = document.querySelector('[role="status"][aria-label="Loading…"] svg');
          firstFrame.resolve({
            hasMenu: menu !== null,
            hasFocus: menu?.contains(document.activeElement),
            opacity: spinner === null ? undefined : getComputedStyle(spinner).opacity
          });
        });
      },
      {once: true, capture: true}
    );
  });
  if (checkIsPhone()) {
    await trigger.tap();
  } else {
    await trigger.click();
  }
  expect(await page.evaluate(() => Reflect.get(window, 'versionFirstFrame'))).toEqual({
    hasMenu: true,
    hasFocus: true,
    opacity: '1'
  });
  const menu = page.getByRole('menu');
  const pin = menu.getByRole('menuitem', {name: `${VERSION}, pinned`});
  await expect(pin).toBeFocused();
  const viewport = menu.locator('..');
  const before = await viewport.boundingBox();
  const pinBox = await pin.boundingBox();
  release.resolve();
  await expect(menu.getByRole('menuitem', {name: '3.0.0', exact: true})).toBeVisible();
  expect(await viewport.boundingBox()).toEqual(before);
  expect(await pin.boundingBox()).toEqual(pinBox);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await expect(menu.getByRole('menuitem', {name: '3.0.0', exact: true})).toBeVisible();
  expect(requests.count).toBe(1);
});

test('listing failure and retry stay in the popover, and Add never shifts the package rows', async ({
  page
}) => {
  await routePackages(page);
  const requests = {count: 0};
  await page.route('https://data.jsdelivr.com/**', async route => {
    requests.count += 1;
    if (requests.count === 1) {
      await route.fulfill({status: 503, body: 'Unavailable'});
      return;
    }
    await route.fulfill({json: {versions: [{version: VERSION}, {version: '3.0.0'}]}});
  });
  await openNotebookText(
    page,
    'retry.typerion.md',
    `${NOTEBOOK}\n\`\`\`toml {.lock}\n[npm]\n"${PACKAGE}" = "${VERSION}"\n\`\`\`\n`
  );
  await openDependencies(page, /^Dependencies/);
  const panel = readPanel(page);
  await panel.getByRole('button', {name: `${PACKAGE}, pinned to ${VERSION}. Change version`}).click();
  await expect(page.getByRole('alert')).toContainText(`Could not list versions of ${PACKAGE}`);
  await page.getByRole('menuitem', {name: 'Retry', exact: true}).click();
  await expect(page.getByRole('menuitem', {name: '3.0.0', exact: true})).toBeVisible();
  await page.keyboard.press('Escape');
  const row = panel.getByRole('list', {name: 'TypeScript packages'}).getByRole('listitem');
  const before = await row.boundingBox();
  const add = panel.getByRole('button', {name: 'Add a TypeScript package'});
  await add.click();
  await readReadyAddForm(page);
  await expect(page.getByRole('textbox', {name: 'Name', exact: true})).toBeFocused();
  expect(await row.boundingBox()).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  expect(await row.boundingBox()).toEqual(before);
  await add.click();
  await readReadyAddForm(page);
  await panel.getByRole('heading', {name: 'TypeScript', exact: true}).click();
  await expect(page.getByRole('form', {name: 'Add a package'})).toHaveCount(0);
  await expect(add).toBeFocused();
  expect(await row.boundingBox()).toEqual(before);
});

test('a chosen version stays busy through a held resolve and the notebook check, without moving its row', async ({
  page
}) => {
  await routePackages(page);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route('https://esm.sh/**', async route => {
    if (route.request().url().includes(`${PACKAGE}@3.0.0`)) {
      started.resolve();
      await release.promise;
    }
    await route.fallback();
  });
  try {
    await openNotebookText(page, 'pending.typerion.md', NOTEBOOK);
    await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
    await openDependencies(page, /^Dependencies/);
    const row = readPanel(page).getByRole('listitem').filter({hasText: PACKAGE});
    const trigger = row.getByRole('button', {name: /Change version/});
    await trigger.click();
    const before = await row.boundingBox();
    await sampleChoiceFrame(page);
    const choice = page.getByRole('menuitem', {name: '3.0.0', exact: true});
    if (checkIsPhone()) {
      await choice.tap();
    } else {
      await choice.click();
    }
    expect(await page.evaluate(() => Reflect.get(window, 'choiceFirstFrame'))).toMatchObject({
      version: '3.0.0',
      isBusy: true,
      opacity: '1',
      status: 'Type-checking…'
    });
    await started.promise;
    await expect(trigger).toHaveAttribute('aria-busy', 'true');
    await expect(trigger).toBeDisabled();
    expect(await row.boundingBox()).toEqual(before);
    await trigger.press('Enter');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const sample = (remaining: number): void => {
            const button = document.querySelector('button[aria-label*="Change version"]');
            if (button?.getAttribute('aria-busy') !== 'true') {
              reject(new Error('The apply indicator ended before the held resolver.'));
              return;
            }
            if (remaining === 0) {
              resolve();
              return;
            }
            requestAnimationFrame(() => sample(remaining - 1));
          };
          sample(12);
        })
    );
    release.resolve();
    await expect(trigger).not.toHaveAttribute('aria-busy', 'true', {timeout: CHECK_MS});
    await expect(trigger).toBeEnabled();
    await expect(trigger).toHaveText('3.0.0');
    await expect(trigger.locator('[data-button-progress]')).toHaveCount(0);
    expect(await row.boundingBox()).toEqual(before);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
  } finally {
    release.resolve();
  }
});

test('an unavailable choice reverts its optimistic version with the registry reason and remains retryable', async ({
  page
}) => {
  await routePackages(page);
  await openNotebookText(page, 'unavailable.typerion.md', NOTEBOOK);
  await rewriteSource(page, `import {format} from '${PACKAGE}';\nexport const value = format('x');`);
  await openDependencies(page, /^Dependencies/);
  const row = readPanel(page).getByRole('listitem').filter({hasText: PACKAGE});
  const trigger = row.getByRole('button', {name: /Change version/});
  await page.route('https://esm.sh/**', async route => {
    if (route.request().url().includes(`${PACKAGE}@3.0.0`)) {
      await route.fulfill({status: 404, body: 'Package not found'});
      return;
    }
    await route.fallback();
  });
  await trigger.click();
  await sampleChoiceFrame(page);
  await page.getByRole('menuitem', {name: '3.0.0', exact: true}).click();
  expect(await page.evaluate(() => Reflect.get(window, 'choiceFirstFrame'))).toMatchObject({
    version: '3.0.0',
    isBusy: true,
    opacity: '1',
    status: 'Type-checking…'
  });
  await expect(trigger).toHaveText(VERSION, {timeout: CHECK_MS});
  await expect(row).toContainText('3.0.0');
  await expect(trigger).not.toHaveAttribute('aria-busy', 'true');
  await expect(trigger).toBeEnabled();
  await expect(trigger.locator('[data-button-progress]')).toHaveCount(0);
  await trigger.click();
  await expect(page.getByRole('menuitem', {name: '3.0.0', exact: true})).toBeVisible();
});

test('another row can check independently and cannot overwrite a version that landed first', async ({
  page
}) => {
  await routePackages(page);
  await page.route('https://data.jsdelivr.com/**', route =>
    route.fulfill({json: {versions: [{version: VERSION}, {version: '3.0.0'}]}})
  );
  const releases = {first: Promise.withResolvers<void>(), second: Promise.withResolvers<void>()};
  const starts = {first: Promise.withResolvers<void>(), second: Promise.withResolvers<void>()};
  await page.route('https://esm.sh/**', async route => {
    const url = route.request().url();
    const key = url.includes('d3-format-alt@3.0.0') ? 'second' : 'first';
    if (url.includes('@3.0.0')) {
      starts[key].resolve();
      await releases[key].promise;
    }
    await route.fallback();
  });
  try {
    await openNotebookText(page, 'parallel-pins.typerion.md', NOTEBOOK);
    await rewriteSource(
      page,
      `import {format} from '${PACKAGE}';\nimport 'd3-format-alt';\nexport const value = format('x');`
    );
    await openDependencies(page, /^Dependencies/);
    const panel = readPanel(page);
    const first = panel.getByRole('button', {name: `${PACKAGE}, pinned to ${VERSION}. Change version`});
    const second = panel.getByRole('button', {name: `d3-format-alt, pinned to ${VERSION}. Change version`});
    await expect(second).toBeVisible({timeout: CHECK_MS});
    await first.click();
    await page.getByRole('menuitem', {name: '3.0.0', exact: true}).click();
    await starts.first.promise;
    await expect(second).not.toHaveAttribute('aria-busy', 'true');
    await second.click();
    await page.getByRole('menuitem', {name: '3.0.0', exact: true}).click();
    await starts.second.promise;
    const firstPending = panel.getByRole('button', {name: `${PACKAGE}, pinned to 3.0.0. Change version`});
    const secondPending = panel.getByRole('button', {name: 'd3-format-alt, pinned to 3.0.0. Change version'});
    await expect(firstPending).toHaveAttribute('aria-busy', 'true');
    await expect(secondPending).toHaveAttribute('aria-busy', 'true');
    releases.second.resolve();
    await expect(secondPending).not.toHaveAttribute('aria-busy', 'true', {timeout: CHECK_MS});
    await expect(firstPending).toHaveAttribute('aria-busy', 'true');
    releases.first.resolve();
    await expect(first).toBeEnabled({timeout: CHECK_MS});
    await expect(
      panel.getByText('The notebook changed. Choose the version again to check it.')
    ).toBeVisible();
    await expect(secondPending).toBeEnabled();
  } finally {
    releases.first.resolve();
    releases.second.resolve();
  }
});

/*
 * Helpers.
 */

/**
 * Samples the paint immediately following the version choice. A menu item takes its choice on
 * `click`, and a tap's `click` can land a frame after its `pointerup`.
 *
 * @sideEffect Listens on the page for the next click.
 */
async function sampleChoiceFrame(page: Page): Promise<void> {
  await page.evaluate(() => {
    const frame = Promise.withResolvers();
    Reflect.set(window, 'choiceFirstFrame', frame.promise);
    document.addEventListener(
      'click',
      () => {
        requestAnimationFrame(() => {
          const button = document.querySelector('button[aria-label*="Change version"]');
          const spinner = button?.querySelector('[data-button-progress]');
          frame.resolve({
            version: button?.textContent,
            isBusy: button?.getAttribute('aria-busy') === 'true',
            opacity:
              spinner === null || spinner === undefined ? undefined : getComputedStyle(spinner).opacity,
            status: [...document.querySelectorAll('[role="status"] [aria-hidden]')].find(
              element => element.textContent === 'Type-checking…'
            )?.textContent
          });
        });
      },
      {once: true, capture: true}
    );
  });
}

/** The panel beside the page, which a narrow screen shows as a sheet over it. */
function readPanel(page: Page): Locator {
  return page
    .getByRole('region', {name: 'Dependencies', exact: true})
    .or(page.getByRole('dialog', {name: 'Dependencies', exact: true}));
}

function checkIsPhone(): boolean {
  return test.info().project.use.isMobile === true || test.info().project.use.hasTouch === true;
}

/** What a reader presses to reach Dependencies: its own button, or a phone's one menu of actions. */
function readOpener(page: Page): Locator {
  return checkIsPhone()
    ? page.getByRole('button', {name: 'More actions', exact: true})
    : page.getByRole('button', {name: /^Dependencies/});
}

/** The primitive holds its paint while the on-screen keyboard settles. */
async function readReadyAddForm(page: Page): Promise<Locator> {
  const form = page.getByRole('form', {name: 'Add a package'});
  await expect(form.locator('..').locator('..')).toHaveCSS('opacity', '1');
  return form;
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
  await expect
    .poll(() =>
      readPanel(page).evaluate(element => Math.abs(element.getBoundingClientRect().right - window.innerWidth))
    )
    .toBeLessThan(1);
  // The panel's slide reaches the edge before it ends, and an overlay inside it opens only once it has.
  await expect(page.locator('[data-entering]')).toHaveCount(0);
  await page.evaluate(() => {
    const frame = Promise.withResolvers<void>();
    requestAnimationFrame(() => requestAnimationFrame(() => frame.resolve()));
    return frame.promise;
  });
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
    const matched = /\/(d3-format(?:-alt)?)(?:@([^/]+))?/.exec(url.pathname);
    const name = matched?.[1] ?? PACKAGE;
    const version = matched?.[2] ?? VERSION;
    if (route.request().method() === 'HEAD') {
      await route.fulfill({
        status: 200,
        headers: {
          ...headers,
          'x-esm-path': `/${name}@${version}/es2022/${name}.mjs`,
          'x-typescript-types': `https://esm.sh/${name}@${version}/index.d.ts`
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
