/*
 * A saved picture shows on a dense screen too. Firefox measures a picture's own width queries in device
 * pixels there, so a picture that chose its capture by width showed none on such a screen.
 */

import {readDrawingInk, shootDrawing} from './figureFilm.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** Two device pixels to a CSS pixel, as on a laptop's dense screen, which Firefox takes from this setting. */
test.use({launchOptions: {firefoxUserPrefs: {'layout.css.devPixelsPerPx': '2'}}});

/** A phone's, a tablet's and a laptop's window, the owner's among them. */
const WINDOW_WIDTHS = [390, 768, 1440, 1709] as const;

const WINDOW_HEIGHT = 1000;

/** A box this inked draws a picture, well above an empty box's or a lone spinner's. */
const MIN_PICTURE_INK = 0.3;

/** How long a decoded picture may take to paint at a box's new size. */
const PAINT_MS = 5_000;

/*
 * Tests.
 */

test("owner report 2026-12-06: the ray tracer's first view shows its picture on a dense screen", async ({
  page
}) => {
  await page.goto('/examples/ray-tracer');
  const figure = page.locator('figure[data-view-cell="camera-view"]');
  const picture = figure.locator('div:has(> img[data-capture-strip])');
  for (const width of WINDOW_WIDTHS) {
    await page.setViewportSize({width, height: WINDOW_HEIGHT});
    await expect(picture, `${width}px`).toBeVisible();
    await expect
      .poll(() => picture.locator('img').evaluate(image => (image as HTMLImageElement).complete))
      .toBe(true);
    await expect
      .poll(async () => readDrawingInk(page, await shootDrawing(picture)), {
        message: `${width}px`,
        timeout: PAINT_MS
      })
      .toBeGreaterThan(MIN_PICTURE_INK);
  }
});
