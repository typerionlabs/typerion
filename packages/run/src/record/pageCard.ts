/*
 * A published page's preview card: its opening figure, as the page draws it, set on a 1200 by 630 card
 * of the figure's own surface. The image work happens in the recorder's browser, on a canvas, so the
 * image carries no image library: the figure is shot, its pixels read to find the drawing, and the
 * card drawn and encoded there.
 */

import type {Locator, Page} from 'playwright-core';

import {computeCardBox, computeCardFrame} from '#/record/previewFraming.ts';
import type {Rgb} from '#/record/previewFraming.ts';

/*
 * Types.
 */

/** A card as it leaves the recorder, each image as base64. */
export type PageCard = {readonly png: string; readonly webp: string};

/*
 * Constants.
 */

/** The size platforms show a shared link's picture at. */
const CARD_SIZE = {width: 1200, height: 630} as const;

/** The room the card leaves round its figure. */
const CARD_PADDING = 24;

/** Empty surface kept round the drawing, so its marks never touch the card's edge. */
const TRIM_MARGIN = 24;

/** A small figure is enlarged at most this far, so it stays sharp. */
const MAX_UPSCALE = 2;

/** The frames a page's figures draw in, in the order a card prefers them. */
const FIGURE_FRAMES = 'iframe[title^="View of cell "], iframe[title^="Figure of cell "]';

const WHITE: Rgb = {red: 255, green: 255, blue: 255};

/*
 * Helpers.
 */

/**
 * The card of the page `page` shows, or `undefined` for a page with no cell to open with.
 * @sideEffect Scrolls the page, and opens and closes a page of its own to draw on.
 */
export async function shootPageCard(page: Page): Promise<PageCard | undefined> {
  const opening = await findOpening(page);
  if (opening === undefined) {
    return undefined;
  }
  const {figure, anchor} = opening;
  await figure.scrollIntoViewIfNeeded();
  const shot = (await figure.screenshot({type: 'png'})).toString('base64');
  const surface = await readSurface(figure);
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
 * What the card shows: the page's first figure, whole, or with no figure its first cell, which keeps
 * its full width and is cut at the card's foot when it runs long.
 */
async function findOpening(
  page: Page
): Promise<{readonly figure: Locator; readonly anchor: 'whole' | 'top'} | undefined> {
  const frame = page.locator(FIGURE_FRAMES).first();
  if ((await frame.count()) > 0) {
    return {figure: frame, anchor: 'whole'};
  }
  const cell = page.getByRole('listitem').first();
  return (await cell.count()) > 0 ? {figure: cell, anchor: 'top'} : undefined;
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
 * Runs in the canvas page: draws `crop` of the shot, in the shot's CSS pixels with `margin` of surface
 * round it, onto a card of the surface's color, centered, and encodes the card both ways.
 */
async function drawCard(options: {
  shot: string;
  surface: {red: number; green: number; blue: number};
  size: {width: number; height: number};
  margin: number;
  crop: {x: number; y: number; width: number; height: number};
  scale: number;
  shotWidth: number;
}): Promise<{png: string; webp: string}> {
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
  const encode = (type: string): string => canvas.toDataURL(type).split(',')[1] ?? '';
  return {png: encode('image/png'), webp: encode('image/webp')};
}
