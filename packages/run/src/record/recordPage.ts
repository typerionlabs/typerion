/*
 * Records a reader page's first render from outside it, in a browser page the caller opened. The page
 * runs every cell and keeps each cell's first result itself. This waits for that run, measures every
 * view and figure frame's height across the widths a column takes, and takes the record back out. A cell
 * that never finishes leaves out only itself and the cells waiting on it, which its readers run live. It
 * writes nothing: the caller stores what it answers. Package export imports keep it callable from plain
 * Node without a bundler's private source aliases.
 */

import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

import {LANGUAGES} from '@typerionlabs/format/languages';
import {RECORDED_PICTURE_WIDTHS} from '@typerionlabs/format/recorded-picture-widths';
import {recordNativeDrawing} from '@typerionlabs/run/native-drawing';
import type {RecordedPicture} from '@typerionlabs/run/native-drawing';
import {computePictureEligibility} from '@typerionlabs/run/picture-eligibility';
import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import type {PageRecorder, RecordedPage} from '@typerionlabs/runtime/page-recorder';
import {readRecordedFigure} from '@typerionlabs/runtime/recorded-figures';
import type {RecordedCellSizing} from '@typerionlabs/runtime/recording';
import {RUNTIME_CHANNEL, viewSizeMessageSchema} from '@typerionlabs/runtime/schemas';
import type {Frame, Locator, Page} from 'playwright-core';
import * as v from 'valibot';

export {computePictureEligibility} from '@typerionlabs/run/picture-eligibility';

/*
 * Types.
 */

export type RecordOptions = {
  /**
   * How long the page's cells have to finish their first run. A cell still running then, and each cell
   * waiting on it, is left out of the record, and the page's record names it as stuck.
   */
  readonly runTimeoutMs: number;
  /** Stops optional figure pictures without discarding the completed run or its measured heights. */
  readonly pictureSignal?: AbortSignal;
  /** A single optional figure's budget, independent of the remaining figures. */
  readonly pictureTimeoutMs?: number;
  /**
   * How many figures' pictures are captured at once, each in its own painter and preview pages. A host
   * sizes it to its machine, since each holds a drawing engine's memory. One by default.
   */
  readonly pictureConcurrency?: number;
};

type FrameKind = keyof RecordedCellSizing;

type FrameMeasures = {
  readonly sizingByCell: ReadonlyMap<string, RecordedCellSizing>;
  readonly unsized: readonly string[];
  readonly unfinishedOutputs: readonly string[];
};

export type FrameSizing = NonNullable<RecordedCellSizing['view']>;

export type SizeSample = {readonly width: number; readonly height: number};

type RecorderWindow = Readonly<Record<string, PageRecorder | undefined>>;

type PainterRequest = {
  /** The display's address, or `undefined` to lay the frame already drawn out again at `width`. */
  readonly src: string | undefined;
  readonly display: Awaited<ReturnType<typeof readRecordedFigure>>;
  readonly theme: 'light' | 'dark';
  readonly timeout: number;
  readonly channel: string;
  readonly width: number;
};

type PainterPromise = PromiseConstructor & {
  withResolvers<T>(): {
    readonly promise: Promise<T>;
    readonly resolve: (value: T) => void;
    readonly reject: (reason: unknown) => void;
  };
};

/** A saved picture's markup: its captures at every reader box width, side by side. */
type PaintedImage = {
  readonly markup: string;
  readonly description: string;
  /** Each capture's height, in the order of `RECORDED_PICTURE_WIDTHS`. */
  readonly heights: readonly number[];
};

type PictureBudget = {
  bytes: number;
  readonly hashes: Set<string>;
  readonly originals: ReadonlySet<string>;
};

/*
 * Constants.
 */

/** The narrowest and widest a frame's column gets on the pages that show one. */
const MIN_WIDTH = 200;
const MAX_WIDTH = 1000;

/**
 * A reader's frame is a whole number of pixels wide, so a step known to the pixel reserves the drawn
 * height at every width, even the few beside a line break or a legend moving under its chart.
 */
const WIDTH_STEP = 1;

/**
 * How many whole widths into a step's shorter side its taller height reaches, for a frame that holds its
 * reservation. Browsers measure text a little differently, so a legend that fits beside or under a chart
 * at one width in the recorder's browser may fit a width over in a reader's.
 */
const STEP_GUARD_PX = 2;

/** The sweep's first pass. A stretch that isn't straight is measured again, down to `WIDTH_STEP`. */
const COARSE_STEP = 32;

/** How long a frame has to appear once its cell is on screen. */
const FRAME_LOAD_MS = 30_000;

/** A frame's height counts once it has held for this many animation frames, or this long has passed. */
const STILL_FRAMES = 2;
const SETTLE_LONGEST_MS = 2000;
const FRAME_WAIT_MS = 100;

const IMAGE_MODE_RULES = [
  '.mode{display:none}.light{display:inline}',
  '@media(prefers-color-scheme:dark){.light{display:none}.dark{display:inline}}',
  '@media(prefers-contrast:more){.light,.dark{display:none}.more-light{display:inline}}',
  '@media(prefers-contrast:more) and (prefers-color-scheme:dark){.more-light{display:none}.more-dark{display:inline}}',
  '@media(forced-colors:active){.mode{display:none}.forced-light{display:inline}}',
  '@media(forced-colors:active) and (prefers-color-scheme:dark){.forced-light{display:none}.forced-dark{display:inline}}'
].join('');
const IMAGE_MODES = [
  {name: 'light', colorScheme: 'light', contrast: 'no-preference', forcedColors: 'none'},
  {name: 'dark', colorScheme: 'dark', contrast: 'no-preference', forcedColors: 'none'},
  {name: 'more-light', colorScheme: 'light', contrast: 'more', forcedColors: 'none'},
  {name: 'more-dark', colorScheme: 'dark', contrast: 'more', forcedColors: 'none'},
  {name: 'forced-light', colorScheme: 'light', contrast: 'no-preference', forcedColors: 'active'},
  {name: 'forced-dark', colorScheme: 'dark', contrast: 'no-preference', forcedColors: 'active'}
] as const;

/** Each kind of frame by the start of its title, which ends with its cell's name. */
const FRAME_TITLES: Readonly<Record<FrameKind, string>> = {
  view: 'View of cell ',
  display: 'Figure of cell '
};

/**
 * A reader's cells, and only them. A cell's value rows are list items until a tree takes their place,
 * which would leave a sweep scrolling to rows no longer there. A hidden cell is never scrolled to.
 */
const CELLS = '[data-cell]';

/**
 * A figure's box, which a cell shows at once and fills with its frame once near the screen. A sweep
 * scrolls to the box itself: a cell taller than the screen that already shows its top isn't scrolled,
 * which can leave a figure under its code too far below to load.
 */
const FIGURE = 'figure[data-pending]';

/** How far a piece may pass from a measured height, in pixels: under what a frame's rounding shows. */
const FIT_TOLERANCE = 0.25;

/** The most pieces a record keeps for one frame. A fit with more is fitted again, more loosely. */
const MAX_PIECES = 16;

/** The steepest piece a record keeps, in pixels of height per pixel of width. */
const MAX_SLOPE = 10;

const HEIGHT_DIGITS = 3;
const SLOPE_DIGITS = 5;

/**
 * Saved pictures are files apart from the page, and each past a first screen loads only as a reader
 * nears it, so this bounds storage and the recorder's answer, not a first view. It holds about fifty
 * typical charts, as many as a recording has time to prove, and keeps the answer far under its cap.
 */
const MAX_PAGE_PICTURE_BYTES = 8 * 1024 * 1024;

/** A slow optional picture leaves the remaining figures time to capture. */
const PICTURE_CAPTURE_MS = 60_000;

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
 * Leaves out of `page`'s record every cell running now, and each cell its failure holds back. Call it
 * when refusing a request the page's cells made, before answering it, so a reader's own run decides
 * what they see rather than a recorded failure their browser wouldn't meet.
 * @sideEffect Marks the running cells in the page's recording.
 */
export async function leaveOutRunningCells(page: Page): Promise<void> {
  await page.evaluate(name => {
    (window as unknown as RecorderWindow)[name]?.leaveOutRunning?.();
  }, PAGE_RECORDER);
}

/**
 * The record of the reader `page` shows, once its cells have run or `runTimeoutMs` has passed. A cell
 * whose frame never loads is recorded without its sizing, so its readers measure it live, and `unsized`
 * names it, for the caller to decide whether a record with a cell that shifts as it draws will do.
 * @throws When the page shows no reader that records, or no cell finished by `runTimeoutMs`.
 * @sideEffect Scrolls the page and resizes its frames while it measures them.
 */
export async function recordPage(
  page: Page,
  options: RecordOptions
): Promise<RecordedPage & {readonly unsized: readonly string[]}> {
  await page
    .waitForFunction(name => (window as unknown as RecorderWindow)[name]?.ran !== undefined, PAGE_RECORDER, {
      timeout: options.runTimeoutMs
    })
    .catch(() => {
      throw new Error('The page never began recording: it shows no reader that knows what it records.');
    });
  // Past the timeout the page records what finished, and leaves the rest for its readers to run.
  const deadline = new AbortController();
  try {
    await Promise.race([
      page.evaluate(name => (window as unknown as RecorderWindow)[name]?.ran, PAGE_RECORDER),
      delay(options.runTimeoutMs, undefined, {signal: deadline.signal})
    ]);
  } finally {
    deadline.abort();
  }
  const {sizingByCell, unsized, unfinishedOutputs} = await measureFrames(page);
  // A prose image the recorder can't load, as on a host its network refuses, is left for each reader's
  // browser to size as it loads, so one remote photo never costs the page its record.
  const images = await page.evaluate(async () => {
    const images = await Promise.all(
      Array.from(document.querySelectorAll<HTMLImageElement>('[data-text-prose] img'), async image => {
        const src = image.getAttribute('src');
        const isDecoded = await image.decode().then(
          () => true,
          () => false
        );
        if (!isDecoded || src === null || image.naturalWidth === 0 || image.naturalHeight === 0) {
          return [];
        }
        return [{src, width: image.naturalWidth, height: image.naturalHeight}];
      })
    );
    return [...new Map(images.flat().map(image => [image.src, image])).values()];
  });
  const record = await page.evaluate(
    ([name, entries]) => {
      const finish = (window as unknown as RecorderWindow)[name]?.finish;
      if (finish === undefined) {
        throw new Error('The page stopped recording before it was asked for its record.');
      }
      return finish(entries);
    },
    [PAGE_RECORDER, [...sizingByCell]] as const
  );
  // Views first: a figure's painter draws with WebGL too, and a browser drops a view's context, the
  // oldest, once a page holds too many.
  const viewed = await addRecordedViewImages(page, {
    ...record,
    manifest: {...record.manifest, unfinishedOutputs, images}
  });
  const recorded = await addRecordedImages(page, viewed, options);
  return {...guardHeldSteps(recorded), unsized};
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

/**
 * `sizing` with each step's taller height held `STEP_GUARD_PX` widths into its shorter side, so a drawing
 * that steps a width early or late in another browser still fits a reservation it never leaves. Every
 * width away from a step keeps its own height.
 */
export function guardSteps(sizing: FrameSizing): FrameSizing {
  const steps = sizing.flatMap((piece, index) => {
    const next = sizing[index + 1];
    if (Math.abs(piece.slope) < MAX_SLOPE || next === undefined) {
      return [];
    }
    return [
      {from: Math.ceil(piece.fromWidth) - STEP_GUARD_PX, to: Math.ceil(next.fromWidth) + STEP_GUARD_PX}
    ];
  });
  const first = sizing[0];
  const last = sizing.at(-1);
  if (steps.length === 0 || first === undefined || last === undefined) {
    return sizing;
  }
  const start = Math.ceil(first.fromWidth);
  const offsets = Array.from({length: 2 * STEP_GUARD_PX + 1}, (_, index) => index - STEP_GUARD_PX);
  const samples = Array.from({length: Math.ceil(last.fromWidth) - start + 1}, (_, index) => {
    const width = start + index;
    const isNearStep = steps.some(step => width >= step.from && width <= step.to);
    const heights = (isNearStep ? offsets : [0]).map(offset => readSizedHeight(sizing, width + offset));
    return {width, height: Math.max(...heights)};
  });
  return fitFrameSizing(samples) ?? sizing;
}

/**
 * A frame's heights across the widths a column takes, in order of width, each width measured once. A
 * coarse pass comes first, and only a stretch that isn't straight is measured again, down to the pixel, so a
 * chart takes a few dozen measurements and wrapping text as many as its line breaks need.
 * @sideEffect Measures through `measure`.
 */
export async function sweepWidths(measure: (width: number) => Promise<number>): Promise<SizeSample[]> {
  const heights = new Map<number, number>();
  const measureOnce = async (width: number): Promise<number> => {
    const known = heights.get(width) ?? (await measure(width));
    heights.set(width, known);
    return known;
  };
  for (let width = MIN_WIDTH; width < MAX_WIDTH; width += COARSE_STEP) {
    await refine(measureOnce, width, Math.min(width + COARSE_STEP, MAX_WIDTH));
  }
  return [...heights]
    .map(([width, height]) => ({width, height}))
    .toSorted((first, second) => first.width - second.width);
}

/** @sideEffect Scrolls to each cell and figure, and sweeps the width of each frame it finds. */
async function measureFrames(page: Page): Promise<FrameMeasures> {
  const unfinishedOutputs = await loadFigures(page);
  const sizingByCell = new Map<string, RecordedCellSizing>();
  const unmeasured = new Set<string>();
  for (const kind of ['view', 'display'] as const) {
    // One at a time: a browser draws a frame only while it is on screen, and a sweep scrolls to its own.
    for (const element of await page.locator(`iframe[title^="${FRAME_TITLES[kind]}"]`).all()) {
      const title = await element.getAttribute('title');
      const cellName = title?.slice(FRAME_TITLES[kind].length);
      if (cellName === undefined) {
        continue;
      }
      if (kind === 'display' && unfinishedOutputs.includes(cellName)) {
        continue;
      }
      const sizing = await measureFrame(element);
      if (sizing === undefined) {
        unmeasured.add(cellName);
      } else {
        sizingByCell.set(cellName, {...sizingByCell.get(cellName), [kind]: sizing});
      }
    }
  }
  // A frame that loaded late, while the sweep scrolled to another, was measured all the same.
  const unsized = new Set([
    ...unmeasured,
    ...unfinishedOutputs.filter(cellName => sizingByCell.get(cellName)?.display === undefined)
  ]);
  return {sizingByCell, unsized: [...unsized], unfinishedOutputs};
}

/**
 * The visible figures that never report a completed drawing. Frame attachment alone is not readiness.
 * A figure loads near the screen, so each is scrolled into view before waiting for its report.
 * @sideEffect Scrolls to each cell and figure.
 */
async function loadFigures(page: Page): Promise<string[]> {
  const unloaded: string[] = [];
  for (const cell of await page.locator(CELLS).filter({visible: true}).all()) {
    await cell.scrollIntoViewIfNeeded();
    if ((await cell.locator('[role="alert"][aria-label^="Figure of cell "]').count()) > 0) {
      unloaded.push(await readCellName(cell));
      continue;
    }
    for (const figure of await cell.locator(FIGURE).all()) {
      await figure.scrollIntoViewIfNeeded();
      const isLoaded = await figure.evaluate((element, timeout) => {
        return new Promise<boolean>(resolve => {
          const finish = (isReady: boolean): void => {
            observer.disconnect();
            clearTimeout(timer);
            resolve(isReady);
          };
          const check = (): void => {
            if (!element.isConnected) {
              finish(false);
            } else if (element.getAttribute('data-pending') === 'false') {
              finish(true);
            }
          };
          const observer = new MutationObserver(check);
          const timer = setTimeout(() => finish(false), timeout);
          observer.observe(document.body, {attributes: true, childList: true, subtree: true});
          check();
        });
      }, FRAME_LOAD_MS);
      if (!isLoaded) {
        unloaded.push(await readCellName(cell));
      }
    }
  }
  return unloaded;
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
    samples.push(
      ...(await sweepWidths(async width => {
        const frameWidth = await element.evaluate((iframe, pixels) => {
          (iframe as HTMLIFrameElement).style.width = `${pixels}px`;
          return iframe.clientWidth;
        }, width);
        return readSettledHeight(frame, frameWidth);
      }))
    );
  } finally {
    await element.evaluate(iframe => {
      (iframe as HTMLIFrameElement).style.removeProperty('width');
    });
  }
  return fitFrameSizing(samples);
}

/**
 * Measures between two widths until the heights there are known to `WIDTH_STEP`: a stretch whose middle
 * lies on the line between its ends is straight and needs no more, and one that doesn't is split.
 * @sideEffect Measures through `measure`.
 */
async function refine(measure: (width: number) => Promise<number>, low: number, high: number): Promise<void> {
  const [lowHeight, highHeight] = [await measure(low), await measure(high)];
  if (high - low <= WIDTH_STEP) {
    return;
  }
  const middle = low + Math.floor((high - low) / 2 / WIDTH_STEP) * WIDTH_STEP;
  const expected = lowHeight + ((highHeight - lowHeight) * (middle - low)) / (high - low);
  if (Math.abs((await measure(middle)) - expected) <= FIT_TOLERANCE) {
    return;
  }
  await refine(measure, low, middle);
  await refine(measure, middle, high);
}

/**
 * A frame's content height at `width` once it has held still, unrounded, so the fit sees the line its
 * layout follows. The page rounds up as the frame's own report does. A frame in another process learns
 * its new width a few frames after the page sets it, and until then lays out at the width before.
 * @throws When the frame never takes `width`.
 */
function readSettledHeight(frame: Frame, width: number): Promise<number> {
  return frame.evaluate(
    async ({frameWidth, stillFrames, longestMs, frameMs}) => {
      const read = (): number => document.documentElement.getBoundingClientRect().height;
      // A frame the browser has stopped drawing never gets its animation frame, so a timer ends each wait.
      const waitFrame = () =>
        new Promise(resolve => {
          requestAnimationFrame(resolve);
          setTimeout(resolve, frameMs);
        });
      const asked = performance.now();
      while (window.innerWidth !== frameWidth) {
        if (performance.now() - asked > longestMs) {
          throw new Error(
            `The frame stayed ${window.innerWidth} px wide after it was set to ${frameWidth} px.`
          );
        }
        await waitFrame();
      }
      const started = performance.now();
      // `let` for the height the frame last held, and how many frames it has held it.
      let last = read();
      let still = 0;
      while (still < stillFrames && performance.now() - started < longestMs) {
        await waitFrame();
        const height = read();
        still = height === last ? still + 1 : 0;
        last = height;
      }
      return last;
    },
    {frameWidth: width, stillFrames: STILL_FRAMES, longestMs: SETTLE_LONGEST_MS, frameMs: FRAME_WAIT_MS}
  );
}

async function readCellName(cell: Locator): Promise<string> {
  const cellName = await cell.getAttribute('data-cell');
  if (cellName === null) {
    throw new Error('A reader cell has no name.');
  }
  return cellName;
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
      slope: clampSlope(roundTo((to.height - from.height) / (to.width - from.width), SLOPE_DIGITS))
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

/**
 * A slope within what a record keeps. Where a line breaks, a frame's height steps by a whole line between
 * two adjacent widths, steeper than any record's piece. The next piece starts at the height after the
 * step, and no whole width lies between the two.
 */
function clampSlope(slope: number): number {
  return Math.min(Math.max(slope, -MAX_SLOPE), MAX_SLOPE);
}

function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/** @sideEffect Paints each captured figure in an isolated page, without starting another notebook runtime. */
async function addRecordedImages(
  page: Page,
  record: RecordedPage,
  options: RecordOptions
): Promise<RecordedPage> {
  const {pictureSignal: signal} = options;
  const checkIsStopped = (): boolean => signal?.aborted === true;
  const unfinishedCellNames = new Set(record.manifest.unfinishedOutputs);
  const figures = record.manifest.cells.flatMap(([name, cell]) => {
    if (unfinishedCellNames.has(name) || cell.status !== 'finished' || cell.display?.kind !== 'figure') {
      return [];
    }
    return [{name, cell, display: cell.display}];
  });
  if (figures.length === 0 || checkIsStopped()) {
    return record;
  }
  const assets = new Map(record.assets);
  const cells = new Map(record.manifest.cells);
  const source = await page.evaluate(
    name => (window as unknown as RecorderWindow)[name]?.pictureSource,
    PAGE_RECORDER
  );
  const address = await readPainterAddress(page);
  if (address === undefined) {
    return record;
  }
  const pictureBudget: PictureBudget = {
    bytes: 0,
    hashes: new Set(),
    originals: new Set(record.assets.map(([hash]) => hash))
  };
  // Each figure stages its assets in its own copy, and admission below follows cell order, so the record
  // is the same whichever capture finishes first.
  const captured = await mapWithin(figures, readPictureConcurrency(options), checkIsStopped, async figure => {
    const capturedAssets = new Map(record.assets);
    const picture = await captureOptionalPicture(page, address, options, painter =>
      captureFigurePicture(page, painter, figure.name, figure.display.hash, capturedAssets, source)
    );
    return picture === undefined ? undefined : {picture, capturedAssets};
  });
  for (const [index, {name, cell, display}] of figures.entries()) {
    const capture = captured[index];
    if (capture === undefined) {
      continue;
    }
    const picture =
      capture.picture.native === undefined
        ? capture.picture
        : admitPicture(
            {native: capture.picture.native, image: capture.picture.image},
            capture.capturedAssets,
            pictureBudget
          );
    cells.set(name, {...cell, display: {...display, ...picture}});
    for (const [hash, json] of capture.capturedAssets) {
      assets.set(hash, json);
    }
  }
  return {
    ...record,
    manifest: {
      ...record.manifest,
      cells: [...cells]
    },
    assets: [...assets]
  };
}

/**
 * `run` over `items`, at most `limit` at once and starting in order, with each answer at its item's index.
 * Once `checkIsStopped` holds, no item starts, and each unstarted item answers `undefined`.
 * @sideEffect Calls `run`.
 */
async function mapWithin<Item, Answer>(
  items: readonly Item[],
  limit: number,
  checkIsStopped: () => boolean,
  run: (item: Item) => Promise<Answer>
): Promise<readonly (Answer | undefined)[]> {
  const answers: (Answer | undefined)[] = items.map(() => undefined);
  const cursor = {next: 0};
  const work = async (): Promise<void> => {
    while (cursor.next < items.length && !checkIsStopped()) {
      const index = cursor.next;
      cursor.next += 1;
      answers[index] = await run(items[index]!);
    }
  };
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, work));
  return answers;
}

/** @throws When the host asks for no capture or a fraction of one. */
function readPictureConcurrency(options: RecordOptions): number {
  const concurrency = options.pictureConcurrency ?? 1;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error(`Picture concurrency must be a whole number of at least 1, not ${concurrency}.`);
  }
  return concurrency;
}

/** @sideEffect Reads an inert same-origin resource for the isolated painter's address space. */
async function readPainterAddress(page: Page): Promise<string | undefined> {
  return page.locator('link[rel="stylesheet"][href]').evaluateAll((links, origin) => {
    const sheet = links.find(
      (link): link is HTMLLinkElement =>
        link instanceof HTMLLinkElement && new URL(link.href).origin === origin
    );
    return sheet?.href;
  }, new URL(page.url()).origin);
}

/** @sideEffect Closes only this picture's painter when its budget or the host's deadline expires. */
async function captureOptionalPicture(
  page: Page,
  address: string,
  options: RecordOptions,
  capture: (painter: Page) => Promise<Partial<RecordedPicture>>
): Promise<Partial<RecordedPicture> | undefined> {
  const painter = await page.context().newPage();
  const signal = options.pictureSignal;
  const stopPicture = (): void => {
    void painter.close().catch(() => undefined);
  };
  signal?.addEventListener('abort', stopPicture, {once: true});
  const timer = setTimeout(stopPicture, options.pictureTimeoutMs ?? PICTURE_CAPTURE_MS);
  try {
    if (signal?.aborted === true) {
      return undefined;
    }
    // An inert resource preserves routed egress without starting another notebook runtime.
    await painter.goto(address, {waitUntil: 'domcontentloaded'});
    await painter.setContent(
      '<!doctype html><html><head><style>html,body{margin:0}iframe{display:block;width:100%;height:1000px;border:0}</style></head><body></body></html>'
    );
    return await capture(painter);
  } catch {
    // Commit only complete pictures, and let the next figure try independently.
    return undefined;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stopPicture);
    await painter.close();
  }
}

/** @sideEffect Captures one complete picture and stages its assets for admission. */
async function captureFigurePicture(
  page: Page,
  painter: Page,
  name: string,
  drawingHash: string,
  assets: Map<string, string>,
  source: PageRecorder['pictureSource']
): Promise<Partial<RecordedPicture>> {
  const json = assets.get(drawingHash);
  if (json === undefined) {
    throw new Error(`The recorded figure of cell ${name} has no drawing file.`);
  }
  const drawing = await readRecordedFigure(drawingHash, json);
  const frameUrl = await page
    .locator(`iframe[title=${JSON.stringify(`Figure of cell ${name}`)}]`)
    .getAttribute('src');
  if (frameUrl === null) {
    throw new Error(`The recorded figure of cell ${name} has no display frame.`);
  }
  const language = source?.cells.find(cell => cell.name === name)?.language;
  if (isNativeFigure(drawing, language)) {
    const captured = await recordNativeDrawing(
      painter,
      drawing.kind === 'vega-lite' ? drawing.specJson : undefined,
      assets,
      async (width, appearance) => {
        const mode = IMAGE_MODES.find(mode => mode.name === appearance)!;
        const painted = await paintFigureFrame(painter, frameUrl, drawing, width, mode);
        return {...painted, resize: (next: number) => resizeFigureFrame(painter, drawing, next, mode)};
      },
      await computePictureEligibility(source, {cellName: name, drawingKind: drawing.kind}),
      'all'
    );
    return {native: captured.native, image: captured.image};
  }
  const image = await paintRecordedImage((width, mode) =>
    paintFigureFrame(painter, frameUrl, drawing, width, mode)
  );
  if (image === undefined) {
    return {};
  }
  const hash = await keepImageAsset(image.markup, assets);
  return {image: {hash, description: image.description, ...computeCaptureSizes(image)}};
}

/** @sideEffect Captures motionless view frames and adds their images to the record. */
async function addRecordedViewImages(page: Page, record: RecordedPage): Promise<RecordedPage> {
  if (
    !record.manifest.cells.some(([, cell]) => cell.status === 'finished' && cell.sizing?.view !== undefined)
  ) {
    return record;
  }
  const assets = new Map(record.assets);
  const cells = new Map(record.manifest.cells);
  const appearance = await page.evaluate(readAppearance);
  try {
    for (const [name, cell] of record.manifest.cells) {
      if (cell.status !== 'finished' || cell.sizing?.view === undefined) {
        continue;
      }
      const image = await captureView(page, name);
      if (image !== undefined) {
        const hash = await keepImageAsset(image.markup, assets);
        cells.set(name, {
          ...cell,
          viewImage: {hash, description: image.description, ...computeCaptureSizes(image)}
        });
      }
    }
  } finally {
    await page.emulateMedia(appearance);
  }
  return {
    ...record,
    manifest: {...record.manifest, cells: [...cells]},
    assets: [...assets]
  };
}

/**
 * The picture of cell `name`'s view, or `undefined` when its WebGL context stayed lost.
 * @sideEffect Scrolls to the view and resizes its frame, then puts its width back.
 */
async function captureView(page: Page, name: string): Promise<PaintedImage | undefined> {
  const element = page.locator(`iframe[title=${JSON.stringify(`View of cell ${name}`)}]`);
  await element.scrollIntoViewIfNeeded();
  const frame = await (await element.elementHandle())?.contentFrame();
  if (frame === undefined || frame === null) {
    throw new Error(`The recorded view of cell ${name} has no frame.`);
  }
  try {
    // A browser restores a dropped context once others free theirs, so a second pass often finds it.
    return (
      (await captureViewPicture(page, element, frame)) ?? (await captureViewPicture(page, element, frame))
    );
  } finally {
    await element.evaluate(iframe => {
      iframe.style.removeProperty('width');
    });
  }
}

/** Runs in the page: the appearance it shows now, which a capture of every appearance puts back. */
function readAppearance() {
  return {
    colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? ('dark' as const) : ('light' as const),
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches
      ? ('reduce' as const)
      : ('no-preference' as const),
    contrast: matchMedia('(prefers-contrast: more)').matches ? ('more' as const) : ('no-preference' as const),
    forcedColors: matchMedia('(forced-colors: active)').matches ? ('active' as const) : ('none' as const)
  };
}

/**
 * A view's picture at every width and appearance, or `undefined` when its WebGL context was lost for any
 * of them, since a lost context draws as an empty box. Its readers then wait for the live view instead.
 * @sideEffect Resizes the view's frame and changes the page's appearance.
 */
async function captureViewPicture(
  page: Page,
  element: Locator,
  frame: Frame
): Promise<PaintedImage | undefined> {
  // `let` for whether any capture found the context lost.
  let hasLostDrawing = false;
  const image = await paintRecordedImage(async (width, mode) => {
    await page.emulateMedia({...mode, reducedMotion: 'reduce'});
    const frameWidth = await element.evaluate((iframe, pixels) => {
      (iframe as HTMLIFrameElement).style.width = `${pixels}px`;
      return iframe.clientWidth;
    }, width);
    const height = await readSettledHeight(frame, frameWidth);
    hasLostDrawing ||= await frame.evaluate(readHasLostDrawing);
    const description = await frame.evaluate(() => {
      const view = document.querySelector('[data-view]') ?? document.body;
      return view.getAttribute('aria-label') ?? document.title;
    });
    return {frame, height, description};
  });
  if (hasLostDrawing || (await frame.evaluate(readHasLostDrawing))) {
    return undefined;
  }
  return image;
}

/**
 * Runs in a view's frame: whether a canvas lost its WebGL context, as a browser does to the oldest once a
 * page holds too many. Its screenshot is an empty box rather than its drawing.
 * @sideEffect Gives a canvas with no context yet a 2D one, which draws nothing.
 */
function readHasLostDrawing(): boolean {
  return Array.from(document.querySelectorAll('canvas')).some(canvas => {
    // A canvas answers only the kind of context it already has, so a 2D one is never asked for WebGL.
    if (canvas.getContext('2d') !== null) {
      return false;
    }
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    return context?.isContextLost() === true;
  });
}

/** The box widths a picture was taken at, and each capture's height, as a record names them. */
function computeCaptureSizes(image: PaintedImage): {
  readonly widths: number[];
  readonly heights: number[];
} {
  return {widths: [...RECORDED_PICTURE_WIDTHS], heights: [...image.heights]};
}

/** @sideEffect Validates and stores the image in `assets`, returning its content hash. */
async function keepImageAsset(markup: string, assets: Map<string, string>): Promise<string> {
  const json = JSON.stringify({kind: 'svg', markup});
  const hash = createHash('sha256').update(json).digest('hex');
  await readRecordedFigure(hash, json);
  assets.set(hash, json);
  return hash;
}

function isNativeFigure(
  drawing: PainterRequest['display'],
  language: string | undefined
): drawing is Extract<PainterRequest['display'], {kind: 'svg' | 'vega-lite'}> {
  if (drawing.kind === 'vega-lite') {
    return true;
  }
  return (
    drawing.kind === 'svg' &&
    ((language !== undefined && LANGUAGES[language as keyof typeof LANGUAGES]?.kind === 'worker') ||
      drawing.markup.includes('<image'))
  );
}

/** @sideEffect Charges unique pictures and removes an optional picture that exceeds the page budget. */
function admitPicture(
  picture: RecordedPicture,
  assets: Map<string, string>,
  budget: PictureBudget
): RecordedPicture {
  const {image, native} = picture;
  if (image === undefined || budget.hashes.has(image.hash)) {
    return {native, image};
  }
  const json = assets.get(image.hash);
  if (json === undefined) {
    throw new Error('A captured picture has no stored asset.');
  }
  const bytes = Buffer.byteLength(json);
  if (budget.bytes + bytes > MAX_PAGE_PICTURE_BYTES) {
    if (!budget.originals.has(image.hash)) {
      assets.delete(image.hash);
    }
    return {
      image: undefined,
      native: {
        ...native,
        appearances: undefined,
        eligibility: {isEligible: false, reason: 'byte-budget'}
      }
    };
  }
  budget.bytes += bytes;
  budget.hashes.add(image.hash);
  return {native, image};
}

/** @sideEffect Captures every width and appearance without rerunning the notebook. */
async function paintRecordedImage(
  paint: (
    width: number,
    mode: (typeof IMAGE_MODES)[number]
  ) => Promise<{readonly frame: Frame; readonly height: number; readonly description: string}>
): Promise<PaintedImage | undefined> {
  const shots = RECORDED_PICTURE_WIDTHS.flatMap(width => IMAGE_MODES.map(mode => ({width, mode})));
  const captures = await shots.reduce<
    Promise<
      readonly {
        readonly width: number;
        readonly mode: string;
        readonly height: number;
        readonly description: string;
        readonly png: string;
      }[]
    >
  >(async (previous, {width, mode}) => {
    const completed = await previous;
    const {frame, height, description} = await paint(width, mode);
    const png = await shootStillFrame(frame);
    return [...completed, {width, mode: mode.name, height, description, png: png.toString('base64')}];
  }, Promise.resolve([]));
  const wide = captures.find(capture => capture.width === RECORDED_PICTURE_WIDTHS.at(-1));
  if (wide === undefined) {
    throw new Error('The figure painter returned no image.');
  }
  const heights = RECORDED_PICTURE_WIDTHS.map(
    width => captures.find(capture => capture.width === width)?.height ?? 0
  );
  // An empty capture has no shape to scale, so a reader waits for the live drawing instead.
  if (heights.some(height => height < 1)) {
    return undefined;
  }
  // The captures side by side, in the order of their widths. A reader's page shows the one its box takes
  // by cropping, since a picture's own width queries see device pixels in Firefox on a dense screen.
  const stripWidth = RECORDED_PICTURE_WIDTHS.reduce((sum, width) => sum + width, 0);
  const stripHeight = Math.max(...heights);
  const groups = RECORDED_PICTURE_WIDTHS.map((width, index) => {
    const x = RECORDED_PICTURE_WIDTHS.slice(0, index).reduce((sum, before) => sum + before, 0);
    const height = heights[index]!;
    const shown = captures.filter(capture => capture.width === width);
    return `<svg x="${x}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${computeImageMarkup(shown, width, height)}</svg>`;
  });
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${stripWidth}" height="${stripHeight}" viewBox="0 0 ${stripWidth} ${stripHeight}"><style>${IMAGE_MODE_RULES}</style>${groups.join('')}</svg>`;
  return {markup, description: wide.description, heights};
}

/**
 * The frame once its drawing holds still: two shots apart that match. A drawing may report its size and
 * then draw again to fill it, as a Plotly chart does once its legend's lines grow its box. One that never
 * holds still within the settling time is taken as it last was.
 * @sideEffect Shoots the frame.
 */
async function shootStillFrame(frame: Frame): Promise<Buffer> {
  const shoot = (): Promise<Buffer> =>
    frame
      .locator('body')
      .screenshot({type: 'png', animations: 'disabled', omitBackground: true, timeout: FRAME_LOAD_MS});
  const started = performance.now();
  // `let` for the shot before, which each new one must match.
  let previous = await shoot();
  while (performance.now() - started < SETTLE_LONGEST_MS) {
    await delay(FRAME_WAIT_MS);
    const next = await shoot();
    if (next.equals(previous)) {
      return next;
    }
    previous = next;
  }
  return previous;
}

/** @sideEffect Draws one appearance at the actual, possibly fractional, frame width. */
async function paintFigureFrame(
  page: Page,
  frameAddress: string,
  drawing: Awaited<ReturnType<typeof readRecordedFigure>>,
  width: number,
  mode: (typeof IMAGE_MODES)[number]
): Promise<{readonly frame: Frame; readonly height: number; readonly description: string}> {
  await page.setViewportSize({width: Math.ceil(width), height: MAX_WIDTH});
  await page.emulateMedia({...mode, reducedMotion: 'reduce'});
  const url = new URL(frameAddress);
  url.searchParams.set('parent', new URL(page.url()).origin);
  url.searchParams.set('theme', mode.colorScheme);
  const {data: _data, ...display} = drawing;
  const received = await page.evaluate(drawPictureFrame, {
    src: url.href,
    display,
    theme: mode.colorScheme,
    timeout: FRAME_LOAD_MS,
    channel: RUNTIME_CHANNEL,
    width
  });
  const parsed = v.safeParse(viewSizeMessageSchema, received);
  if (!parsed.success || parsed.output.isPending === true) {
    throw new Error('The figure painter returned an invalid size.');
  }
  const height = parsed.output.height;
  await page.locator('iframe').evaluate((element, height) => {
    element.style.height = `${height}px`;
  }, height);
  const frame = page.mainFrame().childFrames()[0];
  if (frame === undefined || height > MAX_WIDTH * MAX_SLOPE) {
    throw new Error('The figure cannot fit in a saved image.');
  }
  return {frame, height, description: parsed.output.accessibleName ?? 'Saved figure'};
}

/** @sideEffect Lays the painted frame out again at `width`, as a reader's resized window would. */
async function resizeFigureFrame(
  page: Page,
  drawing: Awaited<ReturnType<typeof readRecordedFigure>>,
  width: number,
  mode: (typeof IMAGE_MODES)[number]
): Promise<void> {
  await page.setViewportSize({width: Math.ceil(width), height: MAX_WIDTH});
  const {data: _data, ...display} = drawing;
  const received = await page.evaluate(drawPictureFrame, {
    src: undefined,
    display,
    theme: mode.colorScheme,
    timeout: FRAME_LOAD_MS,
    channel: RUNTIME_CHANNEL,
    width
  });
  const parsed = v.safeParse(viewSizeMessageSchema, received);
  if (!parsed.success || parsed.output.isPending === true || parsed.output.height > MAX_WIDTH * MAX_SLOPE) {
    throw new Error('The figure painter returned an invalid size.');
  }
  await page.locator('iframe').evaluate((element, height) => {
    element.style.height = `${height}px`;
  }, parsed.output.height);
}

function computeImageMarkup(
  captures: readonly {readonly mode: string; readonly png: string}[],
  width: number,
  height: number
): string {
  const modesByPNG = captures.reduce(
    (groups, {png, mode}) => groups.set(png, [...(groups.get(png) ?? []), mode]),
    new Map<string, readonly string[]>()
  );
  return [...modesByPNG]
    .map(
      ([png, modes]) =>
        `<image class="mode ${modes.join(' ')}" width="${width}" height="${height}" href="data:image/png;base64,${png}"/>`
    )
    .join('');
}

/** @sideEffect Owns the isolated renderer's draw handshake, and its resize handshake once drawn. */
function drawPictureFrame({src, display, theme, timeout, channel, width}: PainterRequest): Promise<unknown> {
  const {promise, resolve, reject} = (Promise as PainterPromise).withResolvers<unknown>();
  document.documentElement.style.colorScheme = theme;
  const previous = document.querySelector('iframe');
  const frame = src === undefined ? previous : document.createElement('iframe');
  if (frame === null) {
    throw new Error('The figure painter has no drawn frame to resize.');
  }
  const origin = new URL(src ?? frame.src).origin;
  const before = frame.clientWidth;
  const stop = (): void => {
    window.clearTimeout(timer);
    window.removeEventListener('message', receive);
  };
  const readMessage = (event: MessageEvent): Record<string, unknown> | undefined => {
    if (event.source !== frame.contentWindow || event.origin !== origin) {
      return undefined;
    }
    const message: unknown = event.data;
    if (typeof message !== 'object' || message === null) {
      return undefined;
    }
    if (!('channel' in message) || message.channel !== channel || !('type' in message)) {
      return undefined;
    }
    return message as Record<string, unknown>;
  };
  const receive = (event: MessageEvent): void => {
    const message = readMessage(event);
    if (message === undefined) {
      return;
    }
    if (message.type === 'display-failed') {
      stop();
      reject(new Error('The saved figure could not be drawn.'));
    }
    if (
      message.type === 'view-size' &&
      message.width === frame.clientWidth &&
      typeof message.height === 'number' &&
      message.height > 0 &&
      message.isPending !== true
    ) {
      stop();
      resolve(message);
    }
  };
  const timer = window.setTimeout(() => {
    stop();
    reject(new Error('The saved figure did not finish drawing.'));
  }, timeout);
  window.addEventListener('message', receive);
  const show = (): void =>
    frame.contentWindow?.postMessage({channel, type: 'show-display', display, theme}, origin);
  frame.style.width = `${width}px`;
  if (src === undefined) {
    // A frame whose own width stays the same lays out nothing new, so it keeps its size.
    if (frame.clientWidth === before) {
      stop();
      resolve({channel, type: 'view-size', width: before, height: frame.getBoundingClientRect().height});
    }
    return promise;
  }
  previous?.remove();
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  frame.onload = show;
  frame.src = src;
  document.body.append(frame);
  return promise;
}

/**
 * `record` with the steps of each chart that holds its reservation guarded: one whose drawing the reader
 * can't paint from the record, and that waits for a live run at its recorded height.
 */
function guardHeldSteps(record: RecordedPage): RecordedPage {
  const cells = record.manifest.cells.map((entry): (typeof record.manifest.cells)[number] => {
    const [cellName, cell] = entry;
    if (cell.status !== 'finished' || cell.display?.kind !== 'figure') {
      return entry;
    }
    const native = cell.display.native;
    const sizing = cell.sizing?.display;
    if (
      native === undefined ||
      sizing === undefined ||
      native.eligibility.isEligible ||
      native.layout === 'fixed'
    ) {
      return entry;
    }
    return [cellName, {...cell, sizing: {...cell.sizing, display: guardSteps(sizing)}}];
  });
  return {...record, manifest: {...record.manifest, cells}};
}

/** A sizing's height at a whole frame width, from the piece a reader's styles choose there. */
function readSizedHeight(sizing: FrameSizing, width: number): number {
  const piece = sizing.findLast((candidate, index) => index === 0 || Math.ceil(candidate.fromWidth) <= width);
  return piece === undefined ? 0 : piece.height + piece.slope * (width - piece.fromWidth);
}
