import {readFile} from 'node:fs/promises';

import {LIBRARY_NODES} from '@typerionlabs/library';
import {chromium} from 'playwright-core';
import {expect, test} from 'vite-plus/test';

/*
 * Constants.
 */

const CARDS = new URL('../../../packages/library/src/cards/', import.meta.url);
const NOTEBOOKS = LIBRARY_NODES.filter(node => node.kind === 'notebook');
const THEMES = ['light', 'dark'] as const;
const SIZES = [
  {suffix: '', width: 1200, height: 630},
  {suffix: '.narrow', width: 640, height: 336}
] as const;

/** Faint code and table surfaces belong to the content box too. */
const INK_THRESHOLD = 3;
const PIXEL_TOLERANCE = 1;

/*
 * Tests.
 */

test('the enlarged R donut keeps its legend edges within two card pixels', async () => {
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    for (const theme of THEMES) {
      for (const {suffix} of SIZES) {
        const image = await readFile(new URL(`examples/parts-and-flows.${theme}${suffix}.webp`, CARDS));
        const transition = await page.evaluate(async encoded => {
          const bitmap = await createImageBitmap(
            await (await fetch(`data:image/webp;base64,${encoded}`)).blob()
          );
          const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
          context.drawImage(bitmap, 0, 0);
          const {data} = context.getImageData(0, Math.round(bitmap.height * 0.4), bitmap.width, 1);
          const swatchBlue = 168;
          const surfaceBlue = data[2]!;
          const solid = Array.from({length: bitmap.width}, (_, x) => x).find(
            x =>
              x > bitmap.width / 2 &&
              data[x * 4] === 76 &&
              data[x * 4 + 1] === 120 &&
              data[x * 4 + 2] === swatchBlue
          );
          if (solid === undefined) {
            throw new Error('The blue legend swatch is missing.');
          }
          // Ten to ninety percent excludes the faint resampling halo on either side of the edge.
          return Array.from({length: 16}, (_, offset) => solid - offset - 1).filter(x => {
            const coverage = (data[x * 4 + 2]! - surfaceBlue) / (swatchBlue - surfaceBlue);
            return coverage > 0.1 && coverage < 0.9;
          }).length;
        }, image.toString('base64'));
        expect(transition, `${theme}${suffix}`).toBeLessThanOrEqual(2);
      }
    }
  } finally {
    await browser.close();
  }
});

test('a fitted orbit draws on the card surface without a saved-image matte in either theme', async () => {
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    for (const theme of THEMES) {
      for (const {suffix, width} of SIZES) {
        const image = await readFile(new URL(`examples/orbits.${theme}${suffix}.webp`, CARDS));
        const pixels = await page.evaluate(
          async ({encoded, width}) => {
            const bitmap = await createImageBitmap(
              await (await fetch(`data:image/webp;base64,${encoded}`)).blob()
            );
            const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
            context.drawImage(bitmap, 0, 0);
            return {
              surface: [...context.getImageData(0, 0, 1, 1).data],
              besideOrbit: [...context.getImageData(Math.round(width / 6), bitmap.height / 2, 1, 1).data]
            };
          },
          {encoded: image.toString('base64'), width}
        );
        expect(pixels.besideOrbit, `${theme}${suffix}`).toEqual(pixels.surface);
      }
    }
  } finally {
    await browser.close();
  }
});

test('every cover keeps its dimensions and drawn content box when the theme changes', async () => {
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    for (const {workspace, name} of NOTEBOOKS) {
      for (const {suffix, width, height} of SIZES) {
        const address = `${workspace}/${name}`;
        const images = await Promise.all(
          THEMES.map(async theme =>
            (await readFile(new URL(`${address}.${theme}${suffix}.webp`, CARDS))).toString('base64')
          )
        );
        const [light, dark] = await page.evaluate(measureImages, {images, threshold: INK_THRESHOLD});
        const label = `${address}${suffix}`;
        expect
          .soft([light?.width, light?.height, dark?.width, dark?.height], label)
          .toEqual([width, height, width, height]);
        for (const drawing of [light!, dark!]) {
          expect.soft(drawing.box.right, `${label} drawn width`).toBeGreaterThan(drawing.box.left);
          expect.soft(drawing.box.bottom, `${label} drawn height`).toBeGreaterThan(drawing.box.top);
        }
        for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
          expect
            .soft(Math.abs(light!.box[edge] - dark!.box[edge]), `${label} ${edge}`)
            .toBeLessThanOrEqual(PIXEL_TOLERANCE);
        }
      }
    }
  } finally {
    await browser.close();
  }
});

async function measureImages({images, threshold}: {images: string[]; threshold: number}) {
  return Promise.all(
    images.map(async encoded => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/webp;base64,${encoded}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const {data} = context.getImageData(0, 0, bitmap.width, bitmap.height);
      const box = {left: bitmap.width, top: bitmap.height, right: 0, bottom: 0};
      // One mutable accumulator avoids an allocation for each decoded pixel.
      for (let y = 0; y < bitmap.height; y += 1) {
        for (let x = 0; x < bitmap.width; x += 1) {
          const at = (y * bitmap.width + x) * 4;
          const contrast = Math.max(
            Math.abs(data[at]! - data[0]!),
            Math.abs(data[at + 1]! - data[1]!),
            Math.abs(data[at + 2]! - data[2]!)
          );
          if (contrast > threshold) {
            box.left = Math.min(box.left, x);
            box.top = Math.min(box.top, y);
            box.right = Math.max(box.right, x + 1);
            box.bottom = Math.max(box.bottom, y + 1);
          }
        }
      }
      return {width: bitmap.width, height: bitmap.height, box};
    })
  );
}
