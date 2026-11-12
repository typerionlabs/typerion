/*
 * Every page of the local app, and a notebook with one of each control in Edit and in Preview, passes
 * axe in light and dark.
 */

import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {gotoHydrated, waitForHydration} from './page.fixture.ts';

/*
 * Types.
 */

type Violation = {readonly id: string; readonly targets: readonly string[]};

/*
 * Constants.
 */

const AXE_PATH = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

/** One of each control, a table and a chart a reader picks from, and a text cell that reads a value. */
const EVERY_CONTROL_PATH = fileURLToPath(new URL('./everyControl.typerion.md', import.meta.url));

const EDIT_PATH = /\/drafts\/[a-z2-7]+\/edit$/;

const COLOR_SCHEMES = ['light', 'dark'] as const;

/** A library article, and a constants set, which each page of the library is one of. */
const LIBRARY_PATHS = ['/examples/stars', '/math/constants'] as const;

/** A library article's first visit prepares it on the server, compile tools included. */
const PREPARE_MS = 60_000;

/** A cell's controls render once its first run settles, which a cold sandbox can take a while to reach. */
const CONTROLS_MS = 30_000;

/*
 * Tests.
 */

for (const colorScheme of COLOR_SCHEMES) {
  test(`in ${colorScheme}, the front page and a missing page pass axe`, async ({page}) => {
    await page.emulateMedia({colorScheme});
    await gotoHydrated(page, '/');
    expect(await readViolations(page)).toEqual([]);

    await page.goto('/no/such/page');
    await waitForHydration(page);
    expect(await readViolations(page)).toEqual([]);
  });

  test(`in ${colorScheme}, a library article and a constants set pass axe`, async ({page}) => {
    test.setTimeout(PREPARE_MS * LIBRARY_PATHS.length);
    await page.emulateMedia({colorScheme});
    for (const path of LIBRARY_PATHS) {
      await gotoHydrated(page, path);
      expect(await readViolations(page)).toEqual([]);
    }
  });

  test(`in ${colorScheme}, a notebook with every control passes axe in Edit and in Preview`, async ({
    page
  }) => {
    await page.emulateMedia({colorScheme});
    await gotoHydrated(page, '/');
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('region', {name: 'Open notebook', exact: true}).locator('label[for]').click();
    await (await choosing).setFiles(EVERY_CONTROL_PATH);
    await expect(page).toHaveURL(EDIT_PATH);
    await expect(page.getByRole('slider', {name: 'Speed'})).toBeVisible({timeout: CONTROLS_MS});
    expect(await readViolations(page)).toEqual([]);

    await page.getByRole('radio', {name: 'Preview', exact: true}).check({force: true});
    await expect(page.getByRole('slider', {name: 'Speed'})).toBeVisible({timeout: CONTROLS_MS});
    expect(await readViolations(page)).toEqual([]);
  });
}

/*
 * Helpers.
 */

/**
 * What axe finds on the page's own document, each rule with the elements it names. A cell's sandboxed
 * frame is another origin, which the runtime's own suites check.
 * @sideEffect Adds axe's script to the page.
 */
async function readViolations(page: Page): Promise<readonly Violation[]> {
  await page.addScriptTag({path: AXE_PATH});
  return page.evaluate(async () => {
    const {violations} = await (
      window as unknown as {
        axe: {run: (context: Document) => Promise<{violations: {id: string; nodes: {target: string[]}[]}[]}>};
      }
    ).axe.run(document);
    return violations.map(violation => ({
      id: violation.id,
      targets: violation.nodes.map(node => node.target.join(' '))
    }));
  });
}
