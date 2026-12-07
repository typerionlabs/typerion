/*
 * A figure's saved picture, which the server paints, hands over to its live drawing with nothing a reader
 * can see: the same ink, in the same place, at every width a reader's box commonly takes.
 */

import type {Locator, Page, Route} from '@playwright/test';
import {RECORDED_PICTURE_WIDTHS} from '@typerionlabs/format/recorded-picture-widths';
import {replayLibraryFeeds} from '@typerionlabs/library/replays';

import {E2E_PORT} from '../playwright.config.ts';
import {compareDrawings, filmFigure, readDrawingInk, shootDrawing} from './figureFilm.fixture.ts';
import {waitForRuntimeIdle} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** One library figure of each kind a picture is saved for, by its article and cell. */
const FIGURE_KINDS = [
  {kind: 'Plotly from Python', article: 'examples/charts', cell: 'series-plotly'},
  {kind: 'Plotly from R', article: 'examples/charts', cell: 'ggplotly'},
  {kind: 'Matplotlib', article: 'examples/charts', cell: 'months'},
  {kind: 'Observable Plot', article: 'examples/over-time-and-spread', cell: 'contour-plot'},
  {kind: 'Canvas 2D view', article: 'examples/graphics', cell: 'canvas'},
  {kind: 'SVG view', article: 'examples/graphics', cell: 'svg'},
  {kind: 'PixiJS view', article: 'examples/graphics', cell: 'pixi'},
  {kind: 'three.js view', article: 'examples/graphics', cell: 'three'},
  {kind: 'D3 figure', article: 'examples/typescript-imports', cell: 'bars'}
] as const;

/** A phone's, a tablet's and a wide window's, whose figure boxes are the widths pictures are taken at. */
const WINDOW_WIDTHS = [390, 768, 1440] as const;

/** Enough height that a figure and its neighbours sit on one screen. */
const WINDOW_HEIGHT = 1200;

/**
 * The most of a drawing's pixels that may differ from the live drawing's. Antialiasing, a native picture's
 * evenly scaled strokes and the pending spinner stay under it, about 5% at most. A Plotly chart that
 * moved its plot 23 px differed by 11%, and a missing or squeezed drawing by far more.
 */
const MAX_DIFFERENCE = 0.06;

/** How far apart two shots of a live drawing must match to show it has stopped laying itself out. */
const STILL_SHOTS_MS = [500, 1000];

/** How long a figure's live drawing may take, its language's runtime loading included. */
const LIVE_MS = 120_000;

/** The Charts example's figures with a saved picture, which the owner saw change size as the page opened. */
const CHARTS_PICTURED = ['series-plotly', 'months'] as const;

/** Long enough for a figure's live drawing to take over from its picture once the page has opened. */
const OPENING_MS = 20_000;

/** A phone's window and a wide one, where the owner opened the Charts example. */
const OPENING_WIDTHS = [390, 1440] as const;

/** The ray tracer's views, painted from pixels a Lua cell computes, which runs only once a reader acts. */
const HELD_VIEWS = [
  'camera-view',
  'hits-view',
  'lambert-view',
  'specular-view',
  'shadow-view',
  'reflection-view',
  'picture'
] as const;

/**
 * Window widths from the narrowest phone to a wide desktop, every 37 px so the steps land at varied
 * offsets from each capture, plus the phones and windows where a box falls between captures.
 */
const SWEPT_WIDTHS = [
  ...Array.from({length: 44}, (_, index) => 320 + index * 37),
  360,
  414,
  430,
  900,
  1920
].toSorted((first, second) => first - second);

/** A wide desktop's window, past where the reader's column stops growing. */
const WIDEST_WINDOW = 1920;

/** A box this inked draws a picture, well above an empty box's or a lone spinner's. */
const MIN_PICTURE_INK = 0.3;

/** How long a decoded picture may take to paint at a box's new size. */
const PAINT_MS = 5_000;

/*
 * Tests.
 */

// An article that reads a live feed reads the answer its record was made from, never the network.
test.beforeEach(({page}) => replayLibraryFeeds(page));

for (const {kind, article, cell} of FIGURE_KINDS) {
  test(`a ${kind}'s saved picture shows what its live drawing does, at a phone's, a tablet's and a wide window's width`, async ({
    browser,
    page
  }) => {
    test.setTimeout(LIVE_MS + WINDOW_WIDTHS.length * LIVE_MS);
    const saved = new Map<number, Awaited<ReturnType<typeof shootDrawing>>>();
    // Without scripts, the server's paint stays: its picture never hands over.
    const context = await browser.newContext({javaScriptEnabled: false});
    try {
      const serverPage = await context.newPage();
      for (const width of WINDOW_WIDTHS) {
        await serverPage.setViewportSize({width, height: WINDOW_HEIGHT});
        await serverPage.goto(`/${article}`);
        const figure = locateFigure(serverPage, cell);
        const picture = locatePicture(figure);
        await expect(picture).toBeVisible();
        await expect
          .poll(() =>
            figure
              .locator('img')
              .first()
              .evaluate(image => (image as HTMLImageElement).complete)
          )
          .toBe(true);
        saved.set(width, await shootDrawing(picture));
      }
    } finally {
      await context.close();
    }

    await page.setViewportSize({width: WINDOW_WIDTHS[0], height: WINDOW_HEIGHT});
    await page.goto(`/${article}#cell-${cell}`);
    for (const width of WINDOW_WIDTHS) {
      await page.setViewportSize({width, height: WINDOW_HEIGHT});
      const figure = locateFigure(page, cell);
      await waitForLiveDrawing(figure);
      const live = await shootDrawing(locateDrawing(figure));
      const picture = saved.get(width);
      if (picture === undefined) {
        throw new Error(`${width}px: no saved picture shows.`);
      }
      expect(await compareDrawings(page, picture, live), `${width}px`).toBeLessThanOrEqual(MAX_DIFFERENCE);
    }
  });
}

for (const cell of CHARTS_PICTURED) {
  test(`owner report 2026-12-04: the Charts example's ${cell} chart shows one size from the moment the page opens`, async ({
    page
  }) => {
    test.setTimeout(OPENING_WIDTHS.length * (LIVE_MS + OPENING_MS));
    for (const width of OPENING_WIDTHS) {
      // Going to the address the page already shows keeps that page open, so each width starts from none.
      await page.goto('about:blank');
      await page.setViewportSize({width, height: WINDOW_HEIGHT});
      const figure = `figure[data-display-cell="${cell}"]`;
      // The runtime waits until the picture shows, so the film holds the handover however fast it is.
      const release = Promise.withResolvers<void>();
      const isSandbox = (url: URL): boolean => url.port === String(E2E_PORT + 1);
      const hold = async (route: Route): Promise<void> => {
        await release.promise;
        await route.fallback();
      };
      await page.route(isSandbox, hold);
      // The frame shares the picture's box from the server's paint on, inside the figure's border.
      const frames = await filmFigure(page, `${figure} iframe`, async () => {
        await page.goto(`/examples/charts#cell-${cell}`);
        await expect(page.locator(figure).locator('img').first()).toBeInViewport();
        await page.evaluate(
          () =>
            new Promise<void>(resolve => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            })
        );
        release.resolve();
        await waitForHandover(page.locator(figure));
      });
      await page.unroute(isSandbox, hold);
      // A cell still running as the page closes would open frozen at the next width, above or in this box.
      await waitForRuntimeIdle(page);
      // A box may wait blank, or with its spinner, until its picture loads. Once it draws, it never changes.
      const drawn = frames.slice(frames.findIndex(frame => !frame.isBlank));
      const unlike = drawn.filter(frame => frame.difference > MAX_DIFFERENCE);
      expect(unlike, `${width}px`).toEqual([]);
    }
  });
}

test('owner report 2026-12-06: a view waiting for its reader shows its painted picture at every window width, never an empty box or a spinner', async ({
  page
}) => {
  test.setTimeout(LIVE_MS + SWEPT_WIDTHS.length * HELD_VIEWS.length * 2_000);
  await page.goto('/examples/ray-tracer');
  for (const width of SWEPT_WIDTHS) {
    await page.setViewportSize({width, height: WINDOW_HEIGHT});
    for (const cell of HELD_VIEWS) {
      const figure = locateFigure(page, cell);
      const picture = locatePicture(figure);
      await expect(picture, `${width}px ${cell}`).toBeVisible();
      await expect(figure.getByRole('status'), `${width}px ${cell}`).toBeHidden();
      await expect
        .poll(() => picture.locator('img').evaluate(image => (image as HTMLImageElement).complete))
        .toBe(true);
      // A box that passes a layout check can still be empty, so its pixels must show the picture.
      await expect
        .poll(async () => readDrawingInk(page, await shootDrawing(picture)), {
          message: `${width}px ${cell}`,
          timeout: PAINT_MS
        })
        .toBeGreaterThan(MIN_PICTURE_INK);
    }
  }
  // The pictures stood alone: no view drew live, since nothing ran the Lua cell.
  await expect(page.locator('figure[data-view-ready="true"]')).toHaveCount(0);
});

test("a view's box at a phone's, a tablet's and a wide window's width is a capture's width, with the sidebar closed or docked", async ({
  page
}) => {
  const view = page.locator('figure[data-view-cell="camera-view"] div:has(> img[data-capture-strip])');
  for (const sidebar of ['closed', 'open']) {
    await page.addInitScript(choice => {
      localStorage.setItem('typerion:sidebar', choice);
    }, sidebar);
    // The column stops growing short of a wide window, so the widest one holds the widest box too.
    const boxes = [
      ...WINDOW_WIDTHS.map((width, index) => [width, RECORDED_PICTURE_WIDTHS[index]!] as const),
      [WIDEST_WINDOW, RECORDED_PICTURE_WIDTHS.at(-1)!] as const
    ];
    for (const [width, box] of boxes) {
      await page.setViewportSize({width, height: WINDOW_HEIGHT});
      await page.goto('/examples/ray-tracer');
      const shown = await page.evaluate(() => document.documentElement.dataset.sidebar);
      const measured = await view.evaluate(element => element.getBoundingClientRect().width);
      expect(measured, `${width}px, sidebar ${shown}`).toBe(box);
    }
  }
});

/*
 * Helpers.
 */

/** The saved picture's box: the box its captures are cropped to, or a native picture's own image. */
function locatePicture(figure: Locator): Locator {
  return figure.locator('div:has(> img[data-capture-strip]), img:not([data-capture-strip])').first();
}

function locateFigure(page: Page, cell: string): Locator {
  return page.locator(`figure[data-display-cell="${cell}"], figure[data-view-cell="${cell}"]`);
}

/**
 * Waits until `figure` shows its live drawing, settled at the window's width, in place of its picture.
 * @sideEffect Scrolls to the figure, which draws only near the screen.
 */
async function waitForLiveDrawing(figure: Locator): Promise<void> {
  await figure.scrollIntoViewIfNeeded();
  await waitForHandover(figure);
  // A pointer over a figure outlines it, which is not its drawing.
  await figure.page().mouse.move(0, 0);
  // A drawing lays itself out again a moment after its box changes width.
  const shots: string[] = [];
  await expect
    .poll(
      async () => {
        shots.push((await shootDrawing(locateDrawing(figure))).shot);
        return shots.length > 1 && shots.at(-1) === shots.at(-2);
      },
      {intervals: STILL_SHOTS_MS}
    )
    .toBe(true);
}

/** Waits until `figure` shows its live drawing in place of its saved picture. */
async function waitForHandover(figure: Locator): Promise<void> {
  const page = figure.page();
  await expect(
    figure.and(page.locator('[data-display-state="ready"], [data-view-ready="true"]'))
  ).toBeVisible({
    timeout: LIVE_MS
  });
  await expect(figure.locator('img').first()).toBeHidden();
  await expect(locateDrawing(figure)).toBeVisible();
}

/** The live drawing's frame, which takes the saved picture's box inside the figure's border. */
function locateDrawing(figure: Locator): Locator {
  return figure.locator('iframe:not([data-covered])').first();
}
