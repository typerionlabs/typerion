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

/** A full-screen shot and the drawing's box within it. */
export type DrawingShot = {
  readonly shot: string;
  readonly box: {readonly x: number; readonly y: number; readonly width: number; readonly height: number};
};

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
    const {difference, ink} = await page.evaluate(compareShots, {
      first: {shot: frame.data, box},
      second: {shot: settled.data, box},
      threshold: PIXEL_DIFFERENCE
    });
    filmed.push({at: Math.round(frame.at - shownAt), difference, isBlank: ink < BLANK_INK});
  }
  return filmed;
}

/**
 * The page as it shows `drawing`'s box now, a full-screen shot and the box within it.
 * @sideEffect Scrolls to the box and shoots the page.
 */
export async function shootDrawing(drawing: Locator): Promise<DrawingShot> {
  await drawing.scrollIntoViewIfNeeded();
  const box = await drawing.boundingBox();
  if (box === null) {
    throw new Error('The drawing has no box.');
  }
  const shot = await drawing.page().screenshot({animations: 'disabled'});
  return {shot: shot.toString('base64'), box};
}

/** The share of pixels unlike between two shot boxes of the same size, the first's own size ruling. */
export async function compareDrawings(page: Page, first: DrawingShot, second: DrawingShot): Promise<number> {
  const {difference} = await page.evaluate(compareShots, {first, second, threshold: PIXEL_DIFFERENCE});
  return difference;
}

/** The share of a shot box's pixels unlike its most common color: none for an empty box. */
export async function readDrawingInk(page: Page, shot: DrawingShot): Promise<number> {
  const {ink} = await page.evaluate(compareShots, {first: shot, second: shot, threshold: PIXEL_DIFFERENCE});
  return ink;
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
 * Runs in the page: the share of pixels in the first shot's box unlike those in the second's, a box the
 * size of the first's laid over each, and the share of the first's unlike its own most common color.
 */
async function compareShots({
  first,
  second,
  threshold
}: {
  first: DrawingShot;
  second: DrawingShot;
  threshold: number;
}): Promise<{readonly difference: number; readonly ink: number}> {
  const width = Math.round(first.box.width);
  const height = Math.round(first.box.height);
  const read = async ({shot, box}: DrawingShot): Promise<Uint8ClampedArray> => {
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
  const [shown, settled] = await Promise.all([read(first), read(second)]);
  const starts = Array.from({length: width * height}, (_, pixel) => pixel * 4);
  const isUnlike = (pixels: Uint8ClampedArray, index: number, other: readonly number[]): boolean =>
    Math.abs(pixels[index]! - other[0]!) +
      Math.abs(pixels[index + 1]! - other[1]!) +
      Math.abs(pixels[index + 2]! - other[2]!) >
    threshold;
  const colors = new Map<number, number>();
  for (const index of starts) {
    const color = (shown[index]! << 16) | (shown[index + 1]! << 8) | shown[index + 2]!;
    colors.set(color, (colors.get(color) ?? 0) + 1);
  }
  const background = [...colors].toSorted((left, right) => right[1] - left[1])[0]![0];
  const channels = [(background >> 16) & 255, (background >> 8) & 255, background & 255];
  const differing = starts.filter(index =>
    isUnlike(shown, index, [settled[index]!, settled[index + 1]!, settled[index + 2]!])
  ).length;
  const inked = starts.filter(index => isUnlike(shown, index, channels)).length;
  return {difference: differing / starts.length, ink: inked / starts.length};
}
