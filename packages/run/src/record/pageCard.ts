/*
 * A published page's preview card: its preview cell or opening figure, as the page draws it, set on a
 * 1200 by 630 card of the figure's own surface. The image work happens in the recorder's browser, on a
 * canvas, so the image carries no image library: the figure is shot, its pixels read to find the
 * drawing, and the card drawn and encoded there.
 */

import type {Locator, Page} from 'playwright-core';

import {computeCardBox, computeCardFrame} from '#/record/previewFraming.ts';
import type {FrameAnchor, Rgb} from '#/record/previewFraming.ts';

/*
 * Types.
 */

/**
 * A card as it leaves the recorder, each image as base64. `narrowWebp` is the same card at a smaller width.
 */
export type PageCard = {readonly png: string; readonly webp: string; readonly narrowWebp: string};

/** What a page's card may be told about its notebook. */
export type PageCardOptions = {
  /** The cell the notebook's front matter names as its `preview`. */
  readonly previewCell?: string;
};

type Opening = {readonly figure: Locator; readonly anchor: FrameAnchor};

/*
 * Constants.
 */

/** The size platforms show a shared link's picture at. */
const CARD_SIZE = {width: 1200, height: 630} as const;

/**
 * The width of the card's smaller copy, for a screen that draws it at no more than this many device
 * pixels. The library's front page names the same width in its `srcset`.
 */
const NARROW_CARD_WIDTH = 640;

/** The room the card leaves round its figure. */
const CARD_PADDING = 24;

/** Empty surface kept round the drawing, so its marks never touch the card's edge. */
const TRIM_MARGIN = 24;

/** A small figure is enlarged at most this far, so it stays sharp. */
const MAX_UPSCALE = 2;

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

/** How long a shot waits for the code in view to be colored, so a highlight that fails never hangs it. */
const HIGHLIGHT_WAIT_MS = 5000;

/** The page's title and summary. */
const PAGE_HEADING = 'header:has(> h1)';

const WHITE: Rgb = {red: 255, green: 255, blue: 255};

/** Frame edges belong to the reader page, not the picture drawn on the card's own surface. */
const CAPTURE_STYLE = `
  [data-page-bar] { visibility: hidden !important; }
  [data-output-card] {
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
  const opening = (await findPreviewCell(page, options.previewCell)) ?? (await findOpening(page));
  if (opening === undefined) {
    return undefined;
  }
  const {figure, anchor} = opening;
  await figure.scrollIntoViewIfNeeded();
  await waitForCodeColors(page);
  const surface = await readSurface(figure);
  // A same-surface halo keeps fractional screenshot bounds from including the page behind the frame.
  const style = `${CAPTURE_STYLE} :root { --typerion-card-capture-surface: rgb(${surface.red} ${surface.green} ${surface.blue}); }`;
  const shot = (await figure.screenshot({type: 'png', style})).toString('base64');
  const canvas = await page.context().newPage();
  try {
    const image = await canvas.evaluate(readPixels, shot);
    const pixels = {...image, data: Uint8Array.from(Buffer.from(image.data, 'base64'))};
    const box = computeCardBox(pixels, surface, TRIM_MARGIN);
    const room = {
      width: CARD_SIZE.width - 2 * CARD_PADDING,
      height: CARD_SIZE.height - 2 * CARD_PADDING
    };
    const frame = computeCardFrame(box, room, MAX_UPSCALE, anchor);
    return await canvas.evaluate(drawCard, {
      shot,
      surface,
      size: CARD_SIZE,
      narrowWidth: NARROW_CARD_WIDTH,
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
 * The preview cell's part a card shows, or `undefined` when the page doesn't show the cell. A text cell
 * is taken whole. A SQL cell is its query. A data cell is its table without search and paging. Any
 * other cell is its figure, or whole with none.
 */
async function findPreviewCell(page: Page, cellName: string | undefined): Promise<Opening | undefined> {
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
  const whole: Opening = {figure: cell, anchor: 'top'};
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
 * What the card opens with when no preview cell is shown: the page's first figure, whole, or with none
 * its first cell of code with what it printed or exported, which keeps its full width and is cut at the
 * card's foot when it runs long, or else the page's title and summary.
 */
async function findOpening(page: Page): Promise<Opening | undefined> {
  const candidates: readonly Opening[] = [
    {figure: page.locator(FIGURE_FRAMES), anchor: 'whole'},
    {figure: page.locator(`${SHOWN_CELLS} :is(${IN_PAGE_FIGURES})`), anchor: 'whole'},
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
      {timeout: HIGHLIGHT_WAIT_MS}
    )
    .catch(() => undefined);
}

/** The color behind the figure: the nearest painted background above its frame, or white. */
async function readSurface(figure: Locator): Promise<Rgb> {
  const backgrounds = await figure.evaluate(element => {
    const colors: string[] = [];
    for (let node: Element | null = element; node !== null; node = node.parentElement) {
      colors.push(getComputedStyle(node).backgroundColor);
    }
    return colors;
  });
  return backgrounds.map(readPaintedColor).find(color => color !== undefined) ?? WHITE;
}

/** A computed background as a color, or `undefined` for one that paints nothing. */
export function readPaintedColor(background: string): Rgb | undefined {
  const [red, green, blue, alpha = 1] = background.match(/[\d.]+/g)?.map(Number) ?? [];
  if (red === undefined || green === undefined || blue === undefined || alpha === 0) {
    return undefined;
  }
  return {red, green, blue};
}

/**
 * Runs in the canvas page: the shot's pixels at one pixel a CSS pixel, which is enough to find where
 * its drawing is.
 */
async function readPixels(shot: string): Promise<{width: number; height: number; data: string}> {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const width = Math.round(bitmap.width / devicePixelRatio);
  const height = Math.round(bitmap.height / devicePixelRatio);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0, width, height);
  const {data} = context.getImageData(0, 0, width, height);
  // In chunks, since one call can't take every byte as an argument.
  const chunks: string[] = [];
  for (let start = 0; start < data.length; start += 32_768) {
    chunks.push(String.fromCharCode(...data.subarray(start, start + 32_768)));
  }
  return {width, height, data: btoa(chunks.join(''))};
}

/**
 * Runs in the canvas page: draws `crop` of the shot, in the shot's CSS pixels
 * with `margin` of surface round it, onto a card of the surface's color,
 * centered, and encodes the card as a PNG and, at two widths, as a WebP.
 */
async function drawCard(options: {
  shot: string;
  surface: {red: number; green: number; blue: number};
  size: {width: number; height: number};
  narrowWidth: number;
  margin: number;
  crop: {x: number; y: number; width: number; height: number};
  scale: number;
  shotWidth: number;
}): Promise<{png: string; webp: string; narrowWebp: string}> {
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
  const narrow = document.createElement('canvas');
  narrow.width = options.narrowWidth;
  narrow.height = Math.round((options.narrowWidth * size.height) / size.width);
  const narrowContext = narrow.getContext('2d')!;
  narrowContext.imageSmoothingQuality = 'high';
  narrowContext.drawImage(canvas, 0, 0, narrow.width, narrow.height);
  const encode = (source: HTMLCanvasElement, type: string): string =>
    source.toDataURL(type).split(',')[1] ?? '';
  return {
    png: encode(canvas, 'image/png'),
    webp: encode(canvas, 'image/webp'),
    narrowWebp: encode(narrow, 'image/webp')
  };
}
