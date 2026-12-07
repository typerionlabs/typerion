import type {Locator, Page} from '@playwright/test';

/*
 * Types.
 */

/**
 * A frame Chromium painted, in milliseconds from the first that showed the figure: its share of pixels
 * unlike the settled frame's, and whether it drew anything in the box at all.
 */
export type FilmedFrame = {readonly at: number; readonly difference: number; readonly isBlank: boolean};

type ShownWindow = Window & {figureShownAt?: number};

type Box = {readonly x: number; readonly y: number; readonly width: number; readonly height: number};

/*
 * Constants.
 */

/** How many frames the page paints after `act` before the film stops, so the last shows it settled. */
const SETTLED_PAINTS = 30;

/** A pixel this far from the other shot's, summed over its channels, differs. Antialiasing stays under it. */
const PIXEL_DIFFERENCE = 60;

/** A box with less ink than this share of its pixels draws nothing but, at most, the pending spinner. */
const BLANK_INK = 0.01;

/*
 * Helpers.
 */

/**
 * Every frame Chromium paints while `act` runs and a moment after, inside the box `selector` names, each
 * against the last. A screencast sends a frame only when the page paints, so a frame shown for a moment is
 * in it. The film starts at the frame from which the whole box sits on screen where it stays.
 * @sideEffect Records the page's screen, and marks when the box first shows.
 */
export async function filmFigure(
  page: Page,
  selector: string,
  act: () => Promise<void>
): Promise<readonly FilmedFrame[]> {
  const cdp = await page.context().newCDPSession(page);
  const frames: {readonly at: number; readonly data: string}[] = [];
  cdp.on('Page.screencastFrame', ({data, metadata, sessionId}) => {
    frames.push({at: (metadata.timestamp ?? 0) * 1000, data});
    void cdp.send('Page.screencastFrameAck', {sessionId}).catch(() => undefined);
  });
  await page.addInitScript(markFigureShown, selector);
  await page.evaluate(markFigureShown, selector);
  await cdp.send('Page.startScreencast', {format: 'png', everyNthFrame: 1});
  await act();
  await page.evaluate(waitForPaints, SETTLED_PAINTS);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  const shownAt = await page.evaluate(() => (window as ShownWindow).figureShownAt);
  if (shownAt === undefined) {
    throw new Error(`The figure ${selector} never showed.`);
  }
  const box = await page.locator(selector).boundingBox();
  const settled = frames.at(-1);
  if (box === null || settled === undefined) {
    throw new Error(`The figure ${selector} has no box or no painted frame.`);
  }
  const filmed: FilmedFrame[] = [];
  // One shot at a time, since a whole film of full screens outgrows what one call can carry.
  for (const frame of frames.filter(shot => shot.at >= shownAt)) {
    const difference = await page.evaluate(computeDifference, {
      first: {shot: frame.data, box},
      second: {shot: settled.data, box},
      threshold: PIXEL_DIFFERENCE
    });
    const ink = await page.evaluate(computeInk, {shot: frame.data, box, threshold: PIXEL_DIFFERENCE});
    filmed.push({at: Math.round(frame.at - shownAt), difference, isBlank: ink < BLANK_INK});
  }
  return filmed;
}

/**
 * The page as it shows `drawing`'s box now, a full-screen shot and the box within it.
 * @sideEffect Scrolls to the box and shoots the page.
 */
export async function shootDrawing(drawing: Locator): Promise<{readonly shot: string; readonly box: Box}> {
  await drawing.scrollIntoViewIfNeeded();
  const box = await drawing.boundingBox();
  if (box === null) {
    throw new Error('The drawing has no box.');
  }
  const shot = await drawing.page().screenshot({animations: 'disabled'});
  return {shot: shot.toString('base64'), box};
}

/** The share of pixels unlike between two shot boxes of the same size, the first's own size ruling. */
export async function compareDrawings(
  page: Page,
  first: Awaited<ReturnType<typeof shootDrawing>>,
  second: Awaited<ReturnType<typeof shootDrawing>>
): Promise<number> {
  return page.evaluate(computeDifference, {first, second, threshold: PIXEL_DIFFERENCE});
}

/**
 * Runs in the page: marks, on the wall clock a screencast also uses, the first frame from which the whole
 * box sits on screen where it stays, so a page still scrolling to it never counts.
 * @sideEffect Writes the window's `figureShownAt` at each frame.
 */
function markFigureShown(selector: string): void {
  if (window.top !== window) {
    return;
  }
  const watched = window as ShownWindow;
  watched.figureShownAt = undefined;
  // `let` for where the box last was, so a move restarts the mark.
  let last = '';
  const check = (): void => {
    const figure = document.querySelector(selector);
    const box = figure?.getBoundingClientRect();
    const isOnScreen =
      figure?.checkVisibility() === true && box !== undefined && box.top >= 0 && box.bottom <= innerHeight;
    // Its corner alone, since a frame that takes its drawn height at the handover has not moved.
    const place = isOnScreen ? `${box.left},${box.top}` : '';
    if (place !== last) {
      watched.figureShownAt = isOnScreen ? performance.timeOrigin + performance.now() : undefined;
      last = place;
    }
    requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

/** Runs in the page: resolves once it has painted `count` more frames. */
function waitForPaints(count: number): Promise<void> {
  return new Promise(resolve => {
    const paint = (left: number): void => {
      if (left === 0) {
        resolve();
        return;
      }
      requestAnimationFrame(() => paint(left - 1));
    };
    paint(count);
  });
}

/**
 * Runs in the page: the share of pixels in the first box of the first shot that differ from those in the
 * second box of the second shot, a box the size of the first's laid over each.
 */
async function computeDifference({
  first: firstShot,
  second: secondShot,
  threshold
}: {
  first: {readonly shot: string; readonly box: Box};
  second: {readonly shot: string; readonly box: Box};
  threshold: number;
}): Promise<number> {
  const width = Math.round(firstShot.box.width);
  const height = Math.round(firstShot.box.height);
  const read = async (shot: string, box: Box): Promise<Uint8ClampedArray> => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
    const scale = bitmap.width / window.innerWidth;
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', {willReadFrequently: true})!;
    context.drawImage(
      bitmap,
      box.x * scale,
      box.y * scale,
      width * scale,
      height * scale,
      0,
      0,
      width,
      height
    );
    return context.getImageData(0, 0, width, height).data;
  };
  const [first, second] = await Promise.all([
    read(firstShot.shot, firstShot.box),
    read(secondShot.shot, secondShot.box)
  ]);
  const pixels = width * height;
  const differing = Array.from({length: pixels}, (_, pixel) => pixel * 4).filter(
    index =>
      Math.abs(first[index]! - second[index]!) +
        Math.abs(first[index + 1]! - second[index + 1]!) +
        Math.abs(first[index + 2]! - second[index + 2]!) >
      threshold
  ).length;
  return differing / pixels;
}

/** Runs in the page: the share of pixels in `box` of `shot` unlike the box's most common color. */
async function computeInk({
  shot,
  box,
  threshold
}: {
  shot: string;
  box: Box;
  threshold: number;
}): Promise<number> {
  const width = Math.round(box.width);
  const height = Math.round(box.height);
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const scale = bitmap.width / window.innerWidth;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', {willReadFrequently: true})!;
  context.drawImage(bitmap, box.x * scale, box.y * scale, width * scale, height * scale, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const starts = Array.from({length: width * height}, (_, pixel) => pixel * 4);
  const colors = new Map<number, number>();
  for (const index of starts) {
    const color = (pixels[index]! << 16) | (pixels[index + 1]! << 8) | pixels[index + 2]!;
    colors.set(color, (colors.get(color) ?? 0) + 1);
  }
  const background = [...colors].toSorted((first, second) => second[1] - first[1])[0]![0];
  const channels = [(background >> 16) & 255, (background >> 8) & 255, background & 255];
  const inked = starts.filter(
    index =>
      Math.abs(pixels[index]! - channels[0]!) +
        Math.abs(pixels[index + 1]! - channels[1]!) +
        Math.abs(pixels[index + 2]! - channels[2]!) >
      threshold
  ).length;
  return inked / starts.length;
}
