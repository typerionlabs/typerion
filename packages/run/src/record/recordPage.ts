/*
 * Records a reader page's first render from outside it, in a browser page the caller opened. The page
 * runs every cell and keeps each cell's first result itself. This waits for that run, measures every
 * view and figure frame's height across the widths a column takes, and takes the record back out. It
 * writes nothing: the caller stores what it answers. One file with no imports of its own package, so a
 * test runner's plain Node loads it as it is.
 */

import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import type {PageRecorder, RecordedPage} from '@typerionlabs/runtime/page-recorder';
import type {RecordedCellSizing} from '@typerionlabs/runtime/recording';
import type {Frame, Locator, Page} from 'playwright-core';

/*
 * Types.
 */

export type RecordOptions = {
  /** How long the page's cells have to finish their first run. */
  readonly runTimeoutMs: number;
};

type FrameKind = keyof RecordedCellSizing;

export type FrameSizing = NonNullable<RecordedCellSizing['view']>;

export type SizeSample = {readonly width: number; readonly height: number};

type RecorderWindow = Readonly<Record<string, PageRecorder | undefined>>;

/*
 * Constants.
 */

/** The narrowest and widest a frame's column gets on the pages that show one, and the step between. */
const MIN_WIDTH = 200;
const MAX_WIDTH = 1000;
const WIDTH_STEP = 4;

/** How long a frame has to appear once its cell is on screen. */
const FRAME_LOAD_MS = 30_000;

/** A frame's height counts once it has held for this many animation frames, or this long has passed. */
const STILL_FRAMES = 3;
const SETTLE_LONGEST_MS = 2000;

/** Each kind of frame by the start of its title, which ends with its cell's name. */
const FRAME_TITLES: Readonly<Record<FrameKind, string>> = {
  view: 'View of cell ',
  display: 'Figure of cell '
};

/** How far a piece may pass from a measured height, in pixels: under what a frame's rounding shows. */
const FIT_TOLERANCE = 0.25;

/** The most pieces a record keeps for one frame. A fit with more is fitted again, more loosely. */
const MAX_PIECES = 16;

const HEIGHT_DIGITS = 3;
const SLOPE_DIGITS = 5;

/*
 * Helpers.
 */

/**
 * Marks `page` as recorded, which its reader reads as it starts. Call it before the page navigates.
 * @sideEffect Adds a script that runs before each document's own.
 */
export async function preparePageRecording(page: Page): Promise<void> {
  await page.addInitScript(name => {
    // The page's frames are other documents, and only the page itself is the reader.
    if (window.top === window) {
      Object.assign(window, {[name]: {}});
    }
  }, PAGE_RECORDER);
}

/**
 * The record of the reader `page` shows, once its cells have run.
 * @throws When the page shows no reader that records, or its run outlasts `runTimeoutMs`.
 * @sideEffect Scrolls the page and resizes its frames while it measures them.
 */
export async function recordPage(page: Page, options: RecordOptions): Promise<RecordedPage> {
  await page
    .waitForFunction(name => (window as unknown as RecorderWindow)[name]?.ran !== undefined, PAGE_RECORDER, {
      timeout: options.runTimeoutMs
    })
    .catch(() => {
      throw new Error('The page never began recording: it shows no reader that knows what it records.');
    });
  const isRun = await Promise.race([
    page.evaluate(name => (window as unknown as RecorderWindow)[name]?.ran?.then(() => true), PAGE_RECORDER),
    new Promise<false>(resolve => setTimeout(() => resolve(false), options.runTimeoutMs))
  ]);
  if (isRun !== true) {
    throw new Error(`The page's cells were still running after ${options.runTimeoutMs} ms.`);
  }
  const sizing = await measureFrames(page);
  return page.evaluate(
    ([name, entries]) => {
      const finish = (window as unknown as RecorderWindow)[name]?.finish;
      if (finish === undefined) {
        throw new Error('The page stopped recording before it was asked for its record.');
      }
      return finish(entries);
    },
    [PAGE_RECORDER, [...sizing]] as const
  );
}

/**
 * The fewest straight pieces that pass within a quarter pixel of every measured height, then one flat
 * piece from the widest sample on, so a frame wider than any measured holds its last height. `samples`
 * are heights at increasing widths. A canvas comes out as one or two pieces. Content that wraps comes
 * out as more, with a steep piece across each width where a line breaks, and a fit past what a record
 * keeps is made again at twice the tolerance until it fits.
 */
export function fitFrameSizing(samples: readonly SizeSample[]): FrameSizing | undefined {
  const last = samples.at(-1);
  if (last === undefined) {
    return undefined;
  }
  const hold = {fromWidth: last.width, height: roundTo(last.height, HEIGHT_DIGITS), slope: 0};
  if (samples.length === 1) {
    return [hold];
  }
  // `let` because each refit doubles the tolerance the one before it used.
  let tolerance = FIT_TOLERANCE;
  let pieces = fitPieces(samples, tolerance);
  while (pieces.length >= MAX_PIECES) {
    tolerance *= 2;
    pieces = fitPieces(samples, tolerance);
  }
  return [...pieces, hold];
}

/** @sideEffect Scrolls to each cell and sweeps the width of each frame it finds. */
async function measureFrames(page: Page): Promise<ReadonlyMap<string, RecordedCellSizing>> {
  const sizingByCell = new Map<string, RecordedCellSizing>();
  // A figure's frame loads only as its cell nears the screen.
  for (const cell of await page.getByRole('listitem').all()) {
    await cell.scrollIntoViewIfNeeded();
  }
  for (const kind of ['view', 'display'] as const) {
    for (const element of await page.locator(`iframe[title^="${FRAME_TITLES[kind]}"]`).all()) {
      const title = await element.getAttribute('title');
      const cellName = title?.slice(FRAME_TITLES[kind].length);
      const sizing = await measureFrame(element);
      if (cellName !== undefined && sizing !== undefined) {
        sizingByCell.set(cellName, {...sizingByCell.get(cellName), [kind]: sizing});
      }
    }
  }
  return sizingByCell;
}

/**
 * One frame's sizing, or `undefined` for a frame that never loads, which its cell then shows unsized.
 * @sideEffect Scrolls to the frame, sets its width across the sweep, and puts it back.
 */
async function measureFrame(element: Locator): Promise<FrameSizing | undefined> {
  await element.scrollIntoViewIfNeeded();
  const frame = await (await element.elementHandle({timeout: FRAME_LOAD_MS}))?.contentFrame();
  if (frame === null || frame === undefined) {
    return undefined;
  }
  await frame.evaluate(() => document.fonts.ready.then(() => undefined));
  const samples: SizeSample[] = [];
  try {
    for (let width = MIN_WIDTH; width <= MAX_WIDTH; width += WIDTH_STEP) {
      await element.evaluate((iframe, pixels) => {
        (iframe as HTMLIFrameElement).style.width = `${pixels}px`;
      }, width);
      samples.push({width, height: await readSettledHeight(frame)});
    }
  } finally {
    await element.evaluate(iframe => {
      (iframe as HTMLIFrameElement).style.removeProperty('width');
    });
  }
  return fitFrameSizing(samples);
}

/**
 * A frame's content height once it has held still, unrounded, so the fit sees the line its layout
 * follows. The page rounds up as the frame's own report does.
 */
function readSettledHeight(frame: Frame): Promise<number> {
  return frame.evaluate(
    async ({stillFrames, longestMs}) => {
      const read = (): number => document.documentElement.getBoundingClientRect().height;
      const started = performance.now();
      // `let` for the height the frame last held, and how many frames it has held it.
      let last = read();
      let still = 0;
      while (still < stillFrames && performance.now() - started < longestMs) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const height = read();
        still = height === last ? still + 1 : 0;
        last = height;
      }
      return last;
    },
    {stillFrames: STILL_FRAMES, longestMs: SETTLE_LONGEST_MS}
  );
}

function fitPieces(samples: readonly SizeSample[], tolerance: number): FrameSizing[number][] {
  const pieces: FrameSizing[number][] = [];
  // `let` because the fit walks the samples, starting each piece where the last one ended.
  let start = 0;
  while (start < samples.length - 1) {
    let end = start + 1;
    while (end + 1 < samples.length && checkIsStraight(samples, start, end + 1, tolerance)) {
      end += 1;
    }
    const from = samples[start]!;
    const to = samples[end]!;
    pieces.push({
      fromWidth: from.width,
      height: roundTo(from.height, HEIGHT_DIGITS),
      slope: roundTo((to.height - from.height) / (to.width - from.width), SLOPE_DIGITS)
    });
    start = end;
  }
  return pieces;
}

/** Whether every sample between `start` and `end` lies within `tolerance` of the line joining them. */
function checkIsStraight(
  samples: readonly SizeSample[],
  start: number,
  end: number,
  tolerance: number
): boolean {
  const from = samples[start]!;
  const to = samples[end]!;
  const slope = (to.height - from.height) / (to.width - from.width);
  return samples
    .slice(start + 1, end)
    .every(
      sample => Math.abs(from.height + slope * (sample.width - from.width) - sample.height) <= tolerance
    );
}

function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
