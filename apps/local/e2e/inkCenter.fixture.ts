import {expect} from '@playwright/test';
import type {Locator} from '@playwright/test';

/*
 * Types.
 */

/** Drawn ink relative to the header's centre, in CSS pixels. */
export type Ink = {
  readonly middle: number;
  /** A non-descending letter's lowest ink edge is its drawn baseline. */
  readonly bottom: number;
};

/*
 * Constants.
 */

const X_HEIGHT_LETTERS = 'acemnorsuvwxz';
const CAP_LETTERS = 'ABCDEFGHIJKLMNOPRSTUVWXYZ0123456789';
export const INK_DEVICE_SCALE = 4;
const RESOLUTION_PX = 1 / INK_DEVICE_SCALE;
/** A baseline rounds to a pixel, and the screenshot resolves a quarter pixel. */
const CENTRE_TOLERANCE_PX = 0.5 + RESOLUTION_PX;
/** The PoC's 0.62 rem capitals, independent of a font's invisible line box. */
export const CELL_HEADER_CAP_PX = 9.92;
const INK_SHARE = 0.5;

/*
 * Helpers.
 */

/**
 * The drawn ink's centre and baseline below the row's centre, rather than its invisible text box.
 * @sideEffect Scrolls and captures the row, saving the screenshot at `path`.
 */
export async function readInk(
  row: Locator,
  parts: Readonly<Record<string, string>>,
  path: string
): Promise<Readonly<Record<string, Ink>>> {
  await row.scrollIntoViewIfNeeded();
  await row.page().mouse.move(0, 0);
  await expect(row.page().getByRole('tooltip')).toHaveCount(0);
  const box = await row.boundingBox();
  if (box === null) {
    throw new Error('The header has no box.');
  }
  const clip = {
    x: Math.floor(box.x),
    y: Math.floor(box.y),
    width: Math.ceil(box.x + box.width) - Math.floor(box.x),
    height: Math.ceil(box.y + box.height) - Math.floor(box.y)
  };
  const shot = (await row.page().screenshot({clip, path, scale: 'device', animations: 'disabled'})).toString(
    'base64'
  );
  return row.evaluate(
    async (element, {selectors, shot, origin, xLetters, capLetters, inkShare}) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d', {willReadFrequently: true});
      if (context === null) {
        throw new Error('No canvas to read the header screenshot.');
      }
      context.drawImage(image, 0, 0);
      const rowBox = element.getBoundingClientRect();
      const scale = image.width / origin.width;
      const line = rowBox.top + element.clientTop + element.clientHeight / 2;
      const channels = [0, 1, 2];
      const bytesPerPixel = 4;
      const byteBits = 8;
      const colorMask = 255;

      function readColumn(left: number, width: number): Ink {
        const x = Math.max(0, Math.round((left - origin.x) * scale));
        const columnWidth = Math.max(1, Math.round(width * scale));
        const pixels = context!.getImageData(x, 0, columnWidth, image.height).data;
        const colors = new Map<number, number>();
        for (let index = 0; index < pixels.length; index += bytesPerPixel) {
          const color =
            (pixels[index]! << (2 * byteBits)) | (pixels[index + 1]! << byteBits) | pixels[index + 2]!;
          colors.set(color, (colors.get(color) ?? 0) + 1);
        }
        const background = [...colors].toSorted((first, second) => second[1] - first[1])[0]?.[0];
        if (background === undefined) {
          throw new Error('The header screenshot has no pixels.');
        }
        const differences = Array.from({length: pixels.length / bytesPerPixel}, (_, pixel) =>
          channels.reduce(
            (sum, channel) =>
              sum +
              Math.abs(
                pixels[pixel * bytesPerPixel + channel]! -
                  ((background >> ((2 - channel) * byteBits)) & colorMask)
              ),
            0
          )
        );
        const strongest = Math.max(...differences);
        if (strongest === 0) {
          throw new Error('The header part has no drawn ink.');
        }
        const inkRows = differences
          .map((difference, pixel) =>
            difference >= strongest * inkShare ? Math.floor(pixel / columnWidth) : -1
          )
          .filter(row => row >= 0);
        const top = Math.min(...inkRows);
        const bottom = Math.max(...inkRows) + 1;
        return {
          middle: origin.y + (top + bottom) / 2 / scale - line,
          bottom: origin.y + bottom / scale - line
        };
      }

      function readPart(part: string, selector: string): Ink {
        const host = element.querySelector(selector);
        if (host === null) {
          throw new Error(`The header has no ${part} at ${selector}.`);
        }
        if (host instanceof SVGElement) {
          const drawn = host.getBoundingClientRect();
          return readColumn(drawn.left, drawn.width);
        }
        const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
          acceptNode: node => {
            if (node.textContent?.trim() !== '' && node.parentElement?.checkVisibility()) {
              return NodeFilter.FILTER_ACCEPT;
            }
            return NodeFilter.FILTER_SKIP;
          }
        });
        const texts: Node[] = [];
        // The walker advances a cursor. Its collection stays local to this screenshot read.
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          texts.push(node);
        }
        const readIsTransformed = (node: Node): boolean =>
          node.parentElement !== null && getComputedStyle(node.parentElement).textTransform !== 'none';
        const drawnText = (node: Node): string => {
          const words = node.textContent ?? '';
          if (readIsTransformed(node)) {
            return words.replace(/\b\w/g, letter => letter.toUpperCase());
          }
          return words;
        };
        const find = (letters: string, nodes: readonly Node[]) =>
          nodes
            .map(node => ({node, index: drawnText(node).search(new RegExp(`[${letters}]`))}))
            .find(found => found.index >= 0);
        const plain = texts.filter(node => !readIsTransformed(node));
        // A transformed letter's range can include following descenders, so prefer literal glyphs.
        const found =
          find(capLetters, plain) ??
          find(capLetters, texts) ??
          find(xLetters, plain) ??
          find(xLetters, texts);
        if (found === undefined) {
          throw new Error(`The header has no visible letter for ${part}.`);
        }
        const range = document.createRange();
        range.setStart(found.node, found.index);
        range.setEnd(found.node, found.index + 1);
        const glyph = range.getBoundingClientRect();
        if (glyph.width === 0) {
          throw new Error(`${part}'s letter is not drawn.`);
        }
        return readColumn(glyph.left, glyph.width);
      }
      return Object.fromEntries(
        Object.entries(selectors).map(([part, selector]) => [part, readPart(part, selector)])
      );
    },
    {
      selectors: parts,
      shot,
      origin: clip,
      xLetters: X_HEIGHT_LETTERS,
      capLetters: CAP_LETTERS,
      inkShare: INK_SHARE
    }
  );
}

/** The words share one drawn baseline, with the tallest capitals centred in the header. */
export function expectSharedBaseline(
  ink: Readonly<Record<string, Ink>>,
  words: readonly string[],
  capPx: number
): void {
  const baselines = words.map(word => ink[word]?.bottom ?? Number.NaN);
  const [first = Number.NaN] = baselines;
  for (let index = 1; index < baselines.length; index++) {
    const baseline = baselines[index] ?? Number.NaN;
    expect
      .soft(Math.abs(baseline - first), `${words[index]} has its own drawn baseline`)
      .toBeLessThanOrEqual(RESOLUTION_PX);
  }
  const capMiddle = first - capPx / 2;
  expect
    .soft(Math.abs(capMiddle), `the capitals sit ${capMiddle} px off centre`)
    .toBeLessThanOrEqual(CENTRE_TOLERANCE_PX);
}

/** Each part's drawn ink is centred within the header. */
export function expectCentred(ink: Readonly<Record<string, Ink>>, parts: readonly string[]): void {
  for (const part of parts) {
    const middle = ink[part]?.middle ?? Number.NaN;
    expect
      .soft(Math.abs(middle), `${part} sits ${middle} px off centre`)
      .toBeLessThanOrEqual(CENTRE_TOLERANCE_PX);
  }
}
