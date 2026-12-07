/*
 * A published page's preview card: its preview cell or opening figure, as the page draws it, framed on a
 * 1200 by 630 card on the theme's page surface. The image work happens in the recorder's browser, on a
 * canvas: the figure is shot, its pixels read to find the drawing, and the card drawn and encoded there.
 */

import type {Locator, Page} from 'playwright-core';

import {
  computeCardBox,
  computeCardFrame,
  computeFillFrame,
  findFullBleedBox,
  INK_THRESHOLD
} from '#/record/previewFraming.ts';
import type {CardFrame, FrameAnchor, Rgb} from '#/record/previewFraming.ts';

/*
 * Types.
 */

/** A card as it leaves the recorder, each image as base64. */
export type PageCard = {
  readonly png: string;
  readonly webp: string;
  readonly framing: CardFrame;
};

/** What a page's card may be told about its notebook. */
export type PageCardOptions = {
  /** The cell the notebook's front matter names as its `preview`. */
  readonly previewCell?: string;
  /** A paired theme keeps the first capture's crop and scale. */
  readonly framing?: CardFrame;
};

export type PageCardOpening = {readonly figure: Locator; readonly anchor: FrameAnchor};

type CardPixels = {width: number; height: number; data: string; hasInk: boolean};

/*
 * Constants.
 */

/** The size platforms show a shared link's picture at. */
const CARD_SIZE = {width: 1200, height: 630} as const;

/** Card-pixel padding stays constant regardless of the figure's capture size. */
const CARD_PADDING = 16;

/** The card supplies its padding, so a scaled CSS-pixel margin would add an uneven inset. */
const TRIM_MARGIN = 0;

/** The frames a page's figures draw in, in the order a card prefers them. */
const FIGURE_FRAMES = 'iframe[title^="View of cell "], iframe[title^="Figure of cell "]';

/** A formula set on its own line, or a diagram, which a page draws in place rather than in a frame. */
const IN_PAGE_FIGURES = '.katex-display, .diagram img';

/** The cells a reader page shows, as code, output or both. */
const SHOWN_CELLS = 'li[data-reader-section]';

/** A cell's Markdown, which marks it a text cell. */
const TEXT_PROSE = '[data-text-prose]';

/** A cell that shows its code with what it printed or exported. */
const CODE_WITH_OUTPUT = `${SHOWN_CELLS}:has(pre[aria-label$=" source"]):has(ol[aria-label="Console output"] li, dl[aria-label^="Values of cell "])`;

/** A block of code still waiting for its colors, which reads `done` once they are set. */
const PENDING_CODE = 'pre[data-highlight="pending"]';

/** Bounds capture readiness so an unfinished drawing or highlight never holds a recording. */
const CAPTURE_WAIT_MS = 5000;

/** A restored width reaches ResizeObserver before its next painted frame. */
const FIGURE_PAINT_FRAMES = 2;

/** The page's title and summary. */
const PAGE_HEADING = 'header:has(> h1)';

/** Frame edges belong to the reader page, not the picture drawn on the card's own surface. */
const CAPTURE_STYLE = `
  [data-page-bar] { visibility: hidden !important; }
  [data-reader-section] { background: transparent !important; }
  [data-reader-section], [data-output-card],
  iframe[title^="View of cell "], iframe[title^="Figure of cell "] {
    outline: none !important;
    border-color: transparent !important;
    border-radius: 0 !important;
    box-shadow: 0 0 0 1px var(--typerion-card-capture-surface) !important;
  }
`;

/*
 * Helpers.
 */

/**
 * The card of the page `page` shows, or `undefined` for a page with nothing to open with. A preview
 * cell the page doesn't show gives way to the card the page would have without one.
 * @sideEffect Scrolls the page, and opens and closes a page of its own to draw on.
 */
export async function shootPageCard(
  page: Page,
  options: PageCardOptions = {}
): Promise<PageCard | undefined> {
  const opening = await findPageCardOpening(page, options.previewCell);
  if (opening === undefined) {
    return undefined;
  }
  const {figure, anchor} = opening;
  await figure.scrollIntoViewIfNeeded();
  await waitForFigure(page, figure);
  await waitForCodeColors(page);
  const surface = await readSurface(page);
  // A same-surface halo keeps fractional screenshot bounds from including the page behind the frame.
  const style = `${CAPTURE_STYLE} :root { --typerion-card-capture-surface: rgb(${surface.red} ${surface.green} ${surface.blue}); }`;
  const canvas = await page.context().newPage();
  try {
    const {shot, image} = await readFigurePixels(figure, canvas, style, surface);
    const room = {
      width: CARD_SIZE.width - 2 * CARD_PADDING,
      height: CARD_SIZE.height - 2 * CARD_PADDING
    };
    const pixels = {...image, data: Buffer.from(image.data, 'base64')};
    const painted = anchor === 'painted' ? findFullBleedBox(pixels, surface) : undefined;
    const fill =
      painted === undefined
        ? undefined
        : computeFillFrame({...painted, x: painted.x + TRIM_MARGIN, y: painted.y + TRIM_MARGIN}, CARD_SIZE);
    const frame =
      options.framing ?? fill ?? computeCardFrame(computeCardBox(pixels, surface, TRIM_MARGIN), room, anchor);
    return await canvas.evaluate(drawCard, {
      shot,
      surface,
      size: CARD_SIZE,
      margin: TRIM_MARGIN,
      crop: frame.crop,
      scale: frame.scale,
      shotWidth: image.width
    });
  } finally {
    await canvas.close();
  }
}

/**
 * The element and anchor the card uses, shared with callers that wait for its theme redraw.
 * @sideEffect Reads the page's current DOM.
 */
export async function findPageCardOpening(
  page: Page,
  previewCell: string | undefined
): Promise<PageCardOpening | undefined> {
  const opening = (await findPreviewCell(page, previewCell)) ?? (await findOpening(page));
  if (opening === undefined) {
    return undefined;
  }
  const isFrame = await opening.figure.evaluate(element => element.tagName === 'IFRAME');
  if (!isFrame) {
    return opening;
  }
  const anchor = await opening.figure.evaluate(element =>
    element.getAttribute('title')?.startsWith('View of cell ') ? 'painted' : 'whole'
  );
  // The shared viewport clips strip neighbors and survives a saved picture's handoff to its live frame.
  const viewport = opening.figure.locator('xpath=..');
  const hasSavedImage = (await viewport.locator('img:visible').count()) > 0;
  return {figure: hasSavedImage ? viewport : opening.figure, anchor};
}

/**
 * The preview cell's part a card shows, or `undefined` when the page doesn't show the cell. A text cell
 * is taken whole. A SQL cell is its query. A data cell is its table without search and paging. Any
 * other cell is its figure, or whole with none.
 */
async function findPreviewCell(
  page: Page,
  cellName: string | undefined
): Promise<PageCardOpening | undefined> {
  if (cellName === undefined) {
    return undefined;
  }
  const cell = page
    .locator(SHOWN_CELLS)
    .and(page.getByRole('listitem', {name: `Cell ${cellName}`, exact: true}))
    .first();
  if ((await cell.count()) === 0) {
    return undefined;
  }
  const whole: PageCardOpening = {figure: cell, anchor: 'top'};
  if ((await cell.locator(TEXT_PROSE).count()) > 0) {
    return whole;
  }
  const parts = [
    cell.locator('pre[aria-label="SQL source"] code'),
    cell.locator(FIGURE_FRAMES),
    cell.getByRole('group', {name: `Table of cell ${cellName}`, exact: true}).locator('table'),
    cell.locator(IN_PAGE_FIGURES)
  ];
  for (const part of parts) {
    if ((await part.count()) > 0) {
      return {figure: part.first(), anchor: 'whole'};
    }
  }
  return whole;
}

/**
 * What the card opens with when no preview cell is shown: the page's first figure or table, whole, or
 * its first code cell with printed or exported values, which keeps its width and opening lines, or
 * else the page's title and summary.
 */
async function findOpening(page: Page): Promise<PageCardOpening | undefined> {
  const candidates: readonly PageCardOpening[] = [
    {figure: page.locator(FIGURE_FRAMES), anchor: 'whole'},
    {figure: page.locator(`${SHOWN_CELLS} :is(${IN_PAGE_FIGURES})`), anchor: 'whole'},
    {
      figure: page.locator(`${SHOWN_CELLS} [role="group"][aria-label^="Table of cell "] table`),
      anchor: 'whole'
    },
    {figure: page.locator(CODE_WITH_OUTPUT), anchor: 'top'},
    {figure: page.locator(PAGE_HEADING), anchor: 'whole'}
  ];
  for (const candidate of candidates) {
    if ((await candidate.figure.count()) > 0) {
      return {figure: candidate.figure.first(), anchor: candidate.anchor};
    }
  }
  return undefined;
}

/**
 * Waits until no code block in view is still waiting for its colors, or for the bound, after which the
 * card is shot as the page stands.
 */
async function waitForCodeColors(page: Page): Promise<void> {
  await page
    .waitForFunction(
      selector =>
        [...document.querySelectorAll(selector)].every(block => {
          const box = block.getBoundingClientRect();
          return box.bottom <= 0 || box.top >= window.innerHeight;
        }),
      PENDING_CODE,
      {timeout: CAPTURE_WAIT_MS}
    )
    .catch(() => undefined);
}

/**
 * A width sweep can leave the chosen frame redrawing after its size has settled.
 * @sideEffect Waits for the restored viewport and its completed drawing.
 */
async function waitForFigure(page: Page, figure: Locator): Promise<void> {
  const element = await figure.elementHandle();
  const frame = await element?.contentFrame();
  if (element === null || frame === null || frame === undefined) {
    return;
  }
  const width = await figure.evaluate(element => element.clientWidth);
  await frame.waitForFunction(
    ({width, paint}) => {
      paint.frames = window.innerWidth === width ? paint.frames + 1 : 0;
      return paint.frames >= paint.required;
    },
    {width, paint: {frames: 0, required: FIGURE_PAINT_FRAMES}},
    {timeout: CAPTURE_WAIT_MS}
  );
  await page.waitForFunction(
    element => element.closest('figure[data-pending]')?.getAttribute('data-pending') !== 'true',
    element,
    {timeout: CAPTURE_WAIT_MS}
  );
}

/** @sideEffect Waits on painted pixels, keeping empty redraws out of stored covers. */
async function readFigurePixels(
  figure: Locator,
  canvas: Page,
  style: string,
  surface: Rgb
): Promise<{shot: string; image: CardPixels}> {
  const deadline = performance.now() + CAPTURE_WAIT_MS;
  while (performance.now() < deadline) {
    await figure.page().bringToFront();
    const shot = (
      await figure.screenshot({type: 'png', style, timeout: Math.max(1, deadline - performance.now())})
    ).toString('base64');
    const image = await canvas.evaluate(readPixels, {shot, surface, threshold: INK_THRESHOLD});
    if (image.hasInk) {
      return {shot, image};
    }
  }
  throw new Error('The chosen figure did not finish painting its cover.');
}

/** Resolves the page's tokens and translucent backgrounds in the browser's color space. */
async function readSurface(page: Page): Promise<Rgb> {
  return page.evaluate(() => {
    const context = new OffscreenCanvas(1, 1).getContext('2d')!;
    context.fillStyle = 'Canvas';
    context.fillRect(0, 0, 1, 1);
    for (const element of [document.documentElement, document.body]) {
      context.fillStyle = getComputedStyle(element).backgroundColor;
      context.fillRect(0, 0, 1, 1);
    }
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
    return {red, green, blue};
  });
}

/**
 * Runs in the canvas page: the shot's pixels at one pixel a CSS pixel, which is enough to find where
 * its drawing is.
 */
async function readPixels({
  shot,
  surface,
  threshold
}: {
  shot: string;
  surface: Rgb;
  threshold: number;
}): Promise<CardPixels> {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const width = Math.round(bitmap.width / devicePixelRatio);
  const height = Math.round(bitmap.height / devicePixelRatio);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0, width, height);
  const {data} = context.getImageData(0, 0, width, height);
  // Mutable offsets avoid allocating a color object for each pixel.
  let hasInk = false;
  for (let at = 0; at < data.length; at += 4) {
    if (
      data[at + 3] !== 0 &&
      Math.max(
        Math.abs(data[at]! - surface.red),
        Math.abs(data[at + 1]! - surface.green),
        Math.abs(data[at + 2]! - surface.blue)
      ) > threshold
    ) {
      hasInk = true;
      break;
    }
  }
  if (!hasInk) {
    return {width, height, data: '', hasInk};
  }
  // In chunks, since one call can't take every byte as an argument.
  const chunks: string[] = [];
  for (let start = 0; start < data.length; start += 32_768) {
    chunks.push(String.fromCharCode(...data.subarray(start, start + 32_768)));
  }
  return {width, height, data: btoa(chunks.join('')), hasInk};
}

/**
 * Runs in the canvas page: draws `crop` of the shot, in the shot's CSS pixels
 * with `margin` of surface round it, onto a card of the surface's color,
 * centered, and encodes the card as a PNG and a WebP.
 */
async function drawCard(options: {
  shot: string;
  surface: {red: number; green: number; blue: number};
  size: {width: number; height: number};
  margin: number;
  crop: {x: number; y: number; width: number; height: number};
  scale: number;
  shotWidth: number;
}): Promise<PageCard> {
  const {shot, surface, size, margin, crop, scale} = options;
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const density = bitmap.width / options.shotWidth;
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = `rgb(${surface.red} ${surface.green} ${surface.blue})`;
  context.fillRect(0, 0, size.width, size.height);
  const left = (size.width - crop.width * scale) / 2;
  const top = (size.height - crop.height * scale) / 2;
  // The crop is in the shot's pixels moved in by the margin, so the shot itself starts that far back.
  context.save();
  context.beginPath();
  context.rect(left, top, crop.width * scale, crop.height * scale);
  context.clip();
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    bitmap,
    left + (margin - crop.x) * scale,
    top + (margin - crop.y) * scale,
    (bitmap.width / density) * scale,
    (bitmap.height / density) * scale
  );
  context.restore();
  const encode = (source: HTMLCanvasElement, type: string): string =>
    source.toDataURL(type).split(',')[1] ?? '';
  return {
    png: encode(canvas, 'image/png'),
    webp: encode(canvas, 'image/webp'),
    framing: {crop, scale}
  };
}
