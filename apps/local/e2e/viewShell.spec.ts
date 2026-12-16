/*
 * A view cell's HTML and CSS, edited in the editor's tabs beside its code.
 */

import type {Page} from '@playwright/test';
import {cacheTestAssets, reportTestAssets} from '@typerionlabs/config/testAssets';
import {replayLibraryFeeds} from '@typerionlabs/library/replays';

import {readSavedStatus, gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** The stars article, whose `glow` view draws a canvas its CSS caps at 560 px wide. */
const STARS_PATH = '/examples/stars';

const GLOW_VIEW = 'iframe[title="View of cell glow"]';

/** Narrower than the article's own cap and than a phone's column, so only the edit explains it. */
const EDITED_WIDTH_PX = 200;

const EDITED_CSS = `canvas { max-width: ${EDITED_WIDTH_PX}px; }`;

/** A library article prepares its notebook on its first visit, which a cold dev server takes a while. */
const PREPARE_MS = 90_000;

/** How long one view may take to run and draw. */
const DRAW_MS = 60_000;

/*
 * Tests.
 */

test.beforeEach(({page}) => replayLibraryFeeds(page));

test("an author edits a view's CSS in its tab, the view redraws with it, and a reload keeps it", async ({
  page,
  isMobile
}) => {
  await editACopy(page, isMobile);
  const glow = page.getByRole('article', {name: 'Cell glow', exact: true});
  const canvas = page.frameLocator(GLOW_VIEW).locator('canvas');
  await expect(canvas).toBeVisible({timeout: DRAW_MS});

  await glow.getByText('CSS', {exact: true}).click();
  const editor = glow.getByRole('textbox', {name: 'CSS shell of cell glow', exact: true});
  await expect(editor).toBeVisible();
  await editor.fill(EDITED_CSS);
  const saved = readSavedStatus(page, {isMobile});
  if (isMobile) {
    await expect(saved).toBeAttached();
  } else {
    await expect(saved).toBeVisible();
  }
  await glow.getByRole('button', {name: 'Run cell glow', exact: true}).click();

  await expect.poll(() => readWidth(page), {timeout: DRAW_MS}).toBeLessThanOrEqual(EDITED_WIDTH_PX);

  await page.reload();
  await glow.getByText('CSS', {exact: true}).click();
  await expect(editor).toHaveText(EDITED_CSS);
  await expect.poll(() => readWidth(page), {timeout: DRAW_MS}).toBeLessThanOrEqual(EDITED_WIDTH_PX);
});

for (const density of [2, 3]) {
  test(`Orbits canvases match scale ${density} without changing their accessible names`, async ({
    playwright,
    isMobile,
    baseURL
  }) => {
    // OOPIFs otherwise retain the process's native density under Chromium's mobile emulation.
    const browser = await playwright.chromium.launch({
      channel: 'chromium',
      args: [`--force-device-scale-factor=${density}`]
    });
    const context = await browser.newContext({
      baseURL,
      viewport: isMobile ? {width: 390, height: 844} : {width: 1024, height: 900},
      deviceScaleFactor: density,
      isMobile,
      hasTouch: isMobile
    });
    try {
      await cacheTestAssets({context});
      const page = await context.newPage();
      await gotoHydrated(page, '/examples/orbits');
      for (const cellName of ['orbit', 'periods', 'system']) {
        const figureName = cellName === 'system' ? 'View' : 'Canvas';
        const frame = page.locator(`iframe[title="View of cell ${cellName}"]`);
        await frame.scrollIntoViewIfNeeded();
        const canvas = page.frameLocator(`iframe[title="View of cell ${cellName}"]`).locator('canvas');
        await expect(canvas).toBeVisible({timeout: DRAW_MS});
        await expect
          .poll(
            () =>
              canvas.evaluate(element => {
                const surface = element as HTMLCanvasElement;
                const box = element.getBoundingClientRect();
                return {
                  width: Math.round((surface.width / box.width) * 100) / 100,
                  height: Math.round((surface.height / box.height) * 100) / 100,
                  device: window.devicePixelRatio
                };
              }),
            {timeout: DRAW_MS}
          )
          .toEqual({width: density, height: density, device: density});
        await expect(
          page.getByRole('figure', {name: `${figureName}. Cell ${cellName}.`, exact: true})
        ).toBeVisible();
      }
    } finally {
      reportTestAssets({context});
      await context.close();
      await browser.close();
    }
  });
}

/*
 * Helpers.
 */

/** @sideEffect Opens the stars article and takes Edit a copy, which opens its draft in the editor. */
async function editACopy(page: Page, isMobile: boolean): Promise<void> {
  await gotoHydrated(page, STARS_PATH);
  await expect(page.locator(GLOW_VIEW)).toBeAttached({timeout: PREPARE_MS});
  // A phone's page bar folds its actions into one menu.
  if (isMobile) {
    await page.getByRole('button', {name: 'More actions'}).click();
    await page.getByRole('menuitem', {name: 'Edit a copy'}).click();
  } else {
    await page.getByRole('button', {name: 'Edit a copy'}).click();
  }
  await expect(page).toHaveURL(/\/drafts\/[^/]+\/edit$/);
}

async function readWidth(page: Page): Promise<number> {
  const box = await page.frameLocator(GLOW_VIEW).locator('canvas').boundingBox();
  return box?.width ?? Number.POSITIVE_INFINITY;
}
