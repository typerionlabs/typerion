import type {Locator, Page} from '@playwright/test';

/*
 * Types.
 */

/**
 * A frame Chromium painted, in milliseconds from the first that showed the figure: its share of pixels
 * unlike the settled frame's, and whether it drew anything in the box at all.
 */
export type FilmedFrame = {readonly at: number; readonly difference: number; readonly isBlank: boolean};

type Rgb = readonly [red: number, green: number, blue: number];

type ShownWindow = Window & {figureShownAt?: number; figureMark?: Rgb};

type Mark = {
  readonly selector: string;
  readonly colors: readonly Rgb[];
  readonly size: number;
};

/** A screencast frame, with the size in CSS pixels that Chromium reports it shows. */
type Frame = {readonly at: number; readonly data: string; readonly width: number; readonly height: number};

/**
 * A full-screen shot and the drawing's box within it. A shot that shows `width` CSS pixels of the page
 * says so, and any other shows the window's width.
 */
export type DrawingShot = {
  readonly shot: string;
  readonly width?: number;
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

/**
 * The square, in CSS pixels, that a page paints in the screen's corner from the frame that first shows
 * the box where it stays. A screencast frame can arrive after that frame's time yet still show the page
 * before it, so only the square tells which frames show the box.
 */
const MARK_SIZE = 4;

/**
 * The square's colors, each far from the next. A move of the box takes the next, so a late frame of the
 * box's old place never reads as its new one. The page `act` starts on and each page it loads have colors
 * of their own, since an old page can linger after a load. A page repeats its first after as many moves
 * as it has colors.
 */
const CURRENT_PAGE_MARKS: readonly Rgb[] = [
  [255, 0, 255],
  [0, 255, 255],
  [255, 255, 0]
];
const LOADED_PAGE_MARKS: readonly Rgb[] = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255]
];

/*
 * Helpers.
 */

/**
 * Every frame Chromium paints while `act` runs and a moment after, inside the box `selector` names, each
 * against the last. A screencast sends a frame only when the page paints, so a frame shown for a moment is
 * in it. The film starts at the frame from which the whole box sits on screen where it stays, and holds
 * only the frames that show the page's corner square from then on.
 * @sideEffect Records the page's screen, and marks the screen's corner while the box shows.
 */
export async function filmFigure(
  page: Page,
  selector: string,
  act: () => Promise<void>
): Promise<readonly FilmedFrame[]> {
  const cdp = await page.context().newCDPSession(page);
  const frames: Frame[] = [];
  cdp.on('Page.screencastFrame', ({data, metadata, sessionId}) => {
    // A frame can be wider and shorter than the page's viewport, still drawn at one pixel per CSS pixel
    // from the corner, so its own size maps it.
    frames.push({
      at: (metadata.timestamp ?? 0) * 1000,
      data,
      width: metadata.deviceWidth,
      height: metadata.deviceHeight
    });
    void cdp.send('Page.screencastFrameAck', {sessionId}).catch(() => undefined);
  });
  await page.addInitScript(markFigureShown, {selector, colors: LOADED_PAGE_MARKS, size: MARK_SIZE});
  await page.evaluate(markFigureShown, {selector, colors: CURRENT_PAGE_MARKS, size: MARK_SIZE});
  await cdp.send('Page.startScreencast', {format: 'png', everyNthFrame: 1});
  await act();
  await page.evaluate(waitForPaints, SETTLED_PAINTS);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  const {figureShownAt: shownAt, figureMark: shownMark} = await page.evaluate(() => {
    const {figureShownAt, figureMark} = window as ShownWindow;
    return {figureShownAt, figureMark};
  });
  if (shownAt === undefined || shownMark === undefined) {
    throw new Error(`The figure ${selector} never showed.`);
  }
  const box = await page.locator(selector).boundingBox();
  if (box === null) {
    throw new Error(`The figure ${selector} has no box.`);
  }
  if (box.x < MARK_SIZE && box.y < MARK_SIZE) {
    throw new Error(`The figure ${selector} sits under the corner mark, so its ink cannot be read.`);
  }
  const marked: Frame[] = [];
  for (const frame of frames) {
    const color = await page.evaluate(readMark, {frame, size: MARK_SIZE});
    if (computeColorDifference(color, shownMark) > PIXEL_DIFFERENCE) {
      continue;
    }
    if (box.x + box.width > frame.width || box.y + box.height > frame.height) {
      throw new Error(`A ${frame.width}×${frame.height} frame cuts off the figure ${selector}.`);
    }
    marked.push(frame);
  }
  const settled = marked.at(-1);
  if (settled === undefined) {
    throw new Error(`No painted frame shows the figure ${selector}.`);
  }
  const filmed: FilmedFrame[] = [];
  // One shot at a time, since a whole film of full screens outgrows what one call can carry.
  for (const frame of marked) {
    const {difference, ink} = await page.evaluate(compareShots, {
      first: {shot: frame.data, width: frame.width, box},
      second: {shot: settled.data, width: settled.width, box},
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

/** The summed channel difference between two colors. */
function computeColorDifference(first: Rgb, second: Rgb): number {
  return first.reduce((sum, channel, index) => sum + Math.abs(channel - second[index]!), 0);
}

/**
 * Runs in the page: marks, on the wall clock a screencast also uses, the first frame from which the whole
 * box sits on screen where it stays, so a page still scrolling to it never counts. From that frame on the
 * screen's corner shows a color that names the box's place, and shows none while the box is off screen.
 * @sideEffect Writes the window's `figureShownAt` and `figureMark` at each frame, and adopts the corner's
 * style sheet.
 */
function markFigureShown({selector, colors, size}: Mark): void {
  if (window.top !== window) {
    return;
  }
  const watched = window as ShownWindow;
  watched.figureShownAt = undefined;
  watched.figureMark = undefined;
  // An adopted sheet paints the corner without adding a node the page's own rendering could meet.
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  // `let` for where the box last was, so a move restarts the mark, and for how many places it has had.
  let last = '';
  let places = 0;
  const check = (): void => {
    const figure = document.querySelector(selector);
    const box = figure?.getBoundingClientRect();
    const isOnScreen =
      figure?.checkVisibility() === true && box !== undefined && box.top >= 0 && box.bottom <= innerHeight;
    // Its corner alone, since a frame that takes its drawn height at the handover has not moved.
    const place = isOnScreen ? `${box.left},${box.top}` : '';
    if (place !== last) {
      last = place;
      if (isOnScreen) {
        const color = colors[places % colors.length]!;
        places += 1;
        watched.figureShownAt = performance.timeOrigin + performance.now();
        watched.figureMark = color;
        sheet.replaceSync(
          `body::after { content: ''; position: fixed; top: 0; left: 0; width: ${size}px; height: ${size}px; ` +
            `background: rgb(${color.join(' ')}); z-index: 2147483647; pointer-events: none; }`
        );
      } else {
        watched.figureShownAt = undefined;
        watched.figureMark = undefined;
        sheet.replaceSync('');
      }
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

/** Runs in the page: the color at the middle of the frame's corner square. */
async function readMark({frame, size}: {frame: Frame; size: number}): Promise<Rgb> {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${frame.data}`)).blob());
  const scale = bitmap.width / frame.width;
  const context = new OffscreenCanvas(1, 1).getContext('2d', {willReadFrequently: true})!;
  const middle = (size / 2) * scale;
  context.drawImage(bitmap, middle, middle, 1, 1, 0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  return [red!, green!, blue!];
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
  const read = async ({
    shot,
    box,
    width: shownWidth = window.innerWidth
  }: DrawingShot): Promise<Uint8ClampedArray> => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
    const scale = bitmap.width / shownWidth;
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
