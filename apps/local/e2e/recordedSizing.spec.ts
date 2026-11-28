/*
 * A library article opens with every frame at its final height, from the record the library keeps of
 * its first render. This checks every record's heights against the frames themselves, which is what
 * catches a record measured with older frames whose heights no longer hold. It also checks the page
 * against layout shift as it loads and as a reader scrolls through it. The record is made in desktop
 * Chromium, so it runs there and at a phone's width.
 */

import {readdirSync, readFileSync} from 'node:fs';

import type {Locator, Page} from '@playwright/test';
import {replayLibraryFeeds} from '@typerionlabs/library/replays';

import {waitForHydration, waitForStillPage} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Sizing = readonly {readonly fromWidth: number; readonly height: number; readonly slope: number}[];

type RecordedFrame = {
  readonly cellName: string;
  readonly kind: 'view' | 'display';
  readonly title: string;
  readonly sizingKey: string;
  readonly sizing: Sizing;
};

type Shift = {readonly value: number; readonly at: number; readonly sources: readonly string[]};

type ShiftWindow = Window & {layoutShifts?: Shift[]};

/*
 * Constants.
 */

const RECORDS = new URL('../../../packages/library/src/records/', import.meta.url);

const RECORD_SUFFIX = '.record.json';

/** Articles a reader loads and scrolls through, from text alone to a page of charts. */
const STEADY_ARTICLES = [
  'examples/phyllotaxis',
  'examples/orbits',
  'examples/charts',
  'examples/text-cells'
] as const;

/** Each frame's title by the kind of frame its record sizes. */
const FRAME_TITLES = {view: 'View of cell ', display: 'Figure of cell '} as const;

/** Every article whose record sizes a frame, since a change to the frames can move any of them. */
const ARTICLES = listSizedArticles();

/** A frame rounds its height up to a whole pixel, and a fit passes within a quarter pixel. */
const HEIGHT_SLACK_PX = 1;

/** Views use OS fonts, whose Mac-recorded line boxes differ by two pixels on Linux. */
const VIEW_FONT_SLACK_PX = 2;

/** How long one frame may take to run and draw, its language's runtime loading included. */
const DRAW_MS = 120_000;

/** How long a frame that has reported may take to report its drawn height. */
const REPORT_MS = 10_000;

/** How long an article's first server preparation may take, compile tools included. */
const PREPARE_MS = 60_000;

/**
 * The most a page's shifts may score in each phase. A math font that swaps in late moves a line of
 * prose by a pixel or less, which scores thousandths, and its cause is the font's, not the record's. A
 * frame or a block of controls that arrives late scores hundredths.
 */
const FONT_SWAP_SHIFT = 0.005;

/** How far a reader scrolls at once, in a fraction of the screen. */
const SCROLL_STEP = 0.8;

/*
 * Tests.
 */

// An article that reads a live feed reads the answer its record was made from, never the network.
test.beforeEach(({page}) => replayLibraryFeeds(page));

for (const article of ARTICLES) {
  test(`${article}'s frames open at their recorded height, and report that same height`, async ({
    browser,
    page,
    request,
    viewport
  }) => {
    const frames = readRecordedFrames(article);
    test.setTimeout(PREPARE_MS + frames.length * DRAW_MS);

    // The server's paint holds each frame's box before any script runs.
    const html = await (await request.get(`/${article}`, {timeout: PREPARE_MS})).text();
    for (const {title, sizingKey} of frames) {
      expect(html, `${title} has no recorded height in the server's paint`).toContain(
        `data-recorded-height="${sizingKey}"`
      );
    }

    const context = await browser.newContext({javaScriptEnabled: false, viewport});
    try {
      const serverPage = await context.newPage();
      await serverPage.goto(`/${article}`);
      for (const {title, sizingKey, sizing} of frames) {
        const stack = serverPage.locator(`[data-recorded-height="${sizingKey}"]`).locator('xpath=../..');
        expect(await readHeightDifference(stack, sizing), `${title}'s server box`).toBeLessThanOrEqual(
          HEIGHT_SLACK_PX
        );
      }
    } finally {
      await context.close();
    }

    await page.goto(`/${article}`);
    await waitForHydration(page);
    for (const {kind, title, sizingKey, sizing} of frames) {
      // The figure survives the handoff from its recorded sizer to its live frame.
      await page
        .locator('figure')
        .filter({
          has: page.locator(`iframe[title="${title}"], [data-recorded-height="${sizingKey}"]`)
        })
        .first()
        .scrollIntoViewIfNeeded();
      const frame = page.locator(`iframe[title="${title}"]`);
      await expect(frame).toBeAttached({timeout: DRAW_MS});
      await expect
        .poll(() => frame.evaluate(element => /--(?:view|frame)-height:\s*\d/.test(element.style.cssText)), {
          timeout: DRAW_MS,
          message: `${title} never reported its height`
        })
        .toBe(true);
      // A view that loads a package reports again once it has drawn, so its last report is its height.
      await expect
        .poll(() => readHeightDifference(frame, sizing), {timeout: REPORT_MS, message: `${title}'s height`})
        .toBeLessThanOrEqual(kind === 'view' ? VIEW_FONT_SLACK_PX : HEIGHT_SLACK_PX);
    }
  });
}

for (const article of STEADY_ARTICLES) {
  test(`${article} holds still as it loads and as a reader scrolls through it, on a first visit and a return`, async ({
    page
  }) => {
    test.setTimeout(PREPARE_MS + 4 * DRAW_MS);
    await page.addInitScript(observeShifts);

    await page.goto(`/${article}`);
    await waitForHydration(page);
    await waitForScreen(page);
    const loading = await readShifts(page);
    await scrollThrough(page);
    const scrolling = (await readShifts(page)).slice(loading.length);

    // A returning reader's page has its frames' heights remembered too. It opens at the top, as a link
    // to it does, rather than where the router restores the last visit's scroll.
    await page.reload();
    await waitForHydration(page);
    await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}));
    await waitForScreen(page);
    const reloading = await readShifts(page);
    await scrollThrough(page);
    const rescrolling = (await readShifts(page)).slice(reloading.length);

    await test.info().attach('layout-shifts', {
      body: JSON.stringify({loading, scrolling, reloading, rescrolling}, undefined, 2),
      contentType: 'application/json'
    });
    for (const [phase, shifts] of Object.entries({loading, scrolling, reloading, rescrolling})) {
      expect(computeShiftScore(shifts), `${phase}: ${JSON.stringify(shifts)}`).toBeLessThanOrEqual(
        FONT_SWAP_SHIFT
      );
    }
  });
}

/*
 * Helpers.
 */

/**
 * Each article the library keeps a record of, as `<workspace>/<name>`, whose record sizes a frame.
 * @throws When none does, as when the records move, so the spec never passes by checking nothing.
 */
function listSizedArticles(): readonly string[] {
  const articles = readdirSync(RECORDS, {recursive: true, encoding: 'utf8'})
    .filter(path => path.endsWith(RECORD_SUFFIX))
    .map(path => path.slice(0, -RECORD_SUFFIX.length))
    .filter(article => readRecordedFrames(article).length > 0)
    .toSorted((left, right) => left.localeCompare(right));
  if (articles.length === 0) {
    throw new Error(`No record under ${RECORDS.pathname} sizes a frame.`);
  }
  return articles;
}

/** Each frame the article's record sizes, by its title, in the record's order. */
function readRecordedFrames(article: string): readonly RecordedFrame[] {
  const manifest = JSON.parse(readFileSync(new URL(`${article}${RECORD_SUFFIX}`, RECORDS), 'utf8')) as {
    readonly cells: readonly (readonly [
      string,
      {readonly sizing?: {readonly view?: Sizing; readonly display?: Sizing}}
    ])[];
  };
  return manifest.cells.flatMap(([cellName, cell]) =>
    (['view', 'display'] as const).flatMap(kind => {
      const sizing = cell.sizing?.[kind];
      if (sizing === undefined) {
        return [];
      }
      return [
        {cellName, kind, title: `${FRAME_TITLES[kind]}${cellName}`, sizingKey: `${cellName}:${kind}`, sizing}
      ];
    })
  );
}

/** How far the frame's height sits from its recorded height at its own width, in CSS pixels. */
async function readHeightDifference(frame: Locator, sizing: Sizing): Promise<number> {
  const box = await frame.boundingBox();
  if (box === null) {
    throw new Error('The frame has no box.');
  }
  return Math.abs(readHeight(sizing, box.width) - box.height);
}

/** A sizing's height at `width`, rounded up to a whole pixel as the page's styles round it. */
function readHeight(sizing: Sizing, width: number): number {
  const piece = sizing.findLast((candidate, index) => index === 0 || candidate.fromWidth <= width);
  if (piece === undefined) {
    throw new Error('The cell recorded no sizing.');
  }
  return Math.ceil(piece.height + piece.slope * (width - piece.fromWidth));
}

/**
 * Keeps every layout shift from the page's start, whether or not the browser flags it as following
 * input: a phone's profile flags a load's own shifts that way.
 * @sideEffect Observes the page's layout shifts.
 */
function observeShifts(): void {
  if (window.top !== window) {
    return;
  }
  const browser = window as ShiftWindow;
  browser.layoutShifts = [];
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      const shift = entry as PerformanceEntry & {value: number; sources: {node?: Node}[]};
      browser.layoutShifts?.push({
        value: shift.value,
        at: Math.round(shift.startTime),
        sources: shift.sources.map(source =>
          source.node instanceof Element ? source.node.outerHTML.slice(0, 200) : String(source.node?.nodeName)
        )
      });
    }
  }).observe({type: 'layout-shift', buffered: true});
}

function computeShiftScore(shifts: readonly Shift[]): number {
  return shifts.reduce((score, shift) => score + shift.value, 0);
}

async function readShifts(page: Page): Promise<readonly Shift[]> {
  return page.evaluate(() => [...((window as ShiftWindow).layoutShifts ?? [])]);
}

/**
 * Waits until every frame on the screen has reported its height, and the page has held still past
 * it.
 * @sideEffect Waits on the page.
 */
async function waitForScreen(page: Page): Promise<void> {
  await waitForStillPage(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const titles = await page
    .locator('iframe[title^="View of cell "], iframe[title^="Figure of cell "]')
    .evaluateAll(frames =>
      frames
        .filter(frame => {
          const {top, bottom} = frame.getBoundingClientRect();
          return bottom > 0 && top < window.innerHeight;
        })
        .map(frame => frame.getAttribute('title'))
    );
  for (const title of titles) {
    const frame = page.locator(`iframe[title="${title}"]`);
    // A height report belongs to the drawn document, not its initial blank or boot page. Offscreen
    // frames may still be navigating and are awaited when reached.
    await expect(frame).toHaveAttribute('style', /--(?:view|frame)-height:\s*\d/, {timeout: DRAW_MS});
    await frame
      .contentFrame()
      .locator('html')
      .evaluate(element => element.ownerDocument.fonts.ready.then(() => undefined));
  }
  await waitForStillPage(page);
}

/**
 * Scrolls a screen at a time to the page's foot, as a reader does, waiting at each for the frames there
 * to report.
 * @sideEffect Scrolls the page.
 */
async function scrollThrough(page: Page): Promise<void> {
  // `let` because each step learns whether it reached the page's foot.
  let isAtFoot = false;
  while (!isAtFoot) {
    isAtFoot = await page.evaluate(step => {
      window.scrollBy({top: window.innerHeight * step, behavior: 'instant'});
      return window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
    }, SCROLL_STEP);
    await waitForScreen(page);
  }
}
