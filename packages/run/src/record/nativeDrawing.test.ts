import {chromium} from 'playwright-core';
import {expect, test} from 'vite-plus/test';

import {classifyDrawing, recordNativeDrawing} from '#/record/nativeDrawing.ts';

/*
 * Constants.
 */

const FIXED = {width: 640, height: 220, mark: 'line', encoding: {x: {field: 'x', type: 'quantitative'}}};
const NATIVE_CAPTURE_TIMEOUT_MS = 60_000;

/*
 * Tests.
 */

for (const [name, spec] of [
  ['default container width', {...FIXED, width: undefined}],
  ['explicit container width', {...FIXED, width: 'container'}],
  ['fit autosize', {...FIXED, autosize: 'fit'}],
  ['faceted layout', {...FIXED, facet: {field: 'group'}}],
  ['responsive legend', {...FIXED, encoding: {color: {field: 'group'}}}],
  ['local-time axis', {...FIXED, encoding: {x: {field: 'time', type: 'temporal'}}}],
  [
    'formatted local-time axis',
    {...FIXED, encoding: {x: {field: 'time', type: 'temporal', format: '%H:%M'}}}
  ],
  ['external data', {...FIXED, data: {url: 'https://example.test/values.json'}}],
  ['container expression', {...FIXED, params: [{name: 'size', expr: 'containerSize()[0]'}]}],
  ['clock transform', {...FIXED, transform: [{calculate: 'now()', as: 'time'}]}],
  ['image mark', {...FIXED, mark: 'image'}],
  ['configured image mark', {...FIXED, mark: {type: 'image', width: 40}}]
] as const) {
  test(`${name} cannot be admitted from matching samples alone`, () => {
    expect(classifyDrawing(spec)).toBe('responsive-layout');
  });
}

test('fixed layered charts and UTC axes can proceed to the drawn-content guard', () => {
  expect(classifyDrawing({...FIXED, layer: [{mark: 'line'}, {mark: 'rule'}]})).toBe('intrinsic-svg');
  expect(classifyDrawing({...FIXED, data: {values: [{x: 1, expr: 'now()'}]}})).toBe('intrinsic-svg');
  expect(
    classifyDrawing({...FIXED, encoding: {x: {field: 'time', type: 'temporal', scale: {type: 'utc'}}}})
  ).toBe('intrinsic-svg');
});

test(
  'deduplicated native appearances keep their own SVG paint servers',
  async () => {
    const browser = await chromium.launch({headless: true});
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const assets = new Map<string, string>();
      const recorded = await recordNativeDrawing(
        page,
        JSON.stringify({width: 100, height: 100, mark: 'rect'}),
        assets,
        async (width, appearance) => {
          await page.setViewportSize({width: Math.ceil(width), height: 300});
          await page.emulateMedia({
            colorScheme: appearance.endsWith('dark') ? 'dark' : 'light',
            contrast: appearance.startsWith('more-') ? 'more' : 'no-preference',
            forcedColors: appearance.startsWith('forced-') ? 'active' : 'none'
          });
          const color = appearance.endsWith('dark') ? 'lime' : 'red';
          await page.setContent(
            `<!doctype html><body style="box-sizing:border-box;margin:0;padding:12px;width:${width}px"><style>svg{display:block;max-width:100%;height:auto;margin-inline:auto}</style><div data-display><svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100" style="forced-color-adjust:none"><defs><linearGradient id="paint"><stop stop-color="${color}"/><stop offset="1" stop-color="${color}"/></linearGradient></defs><rect width="100" height="100" fill="url(#paint)"/></svg></div></body>`
          );
          return {frame: page.mainFrame(), description: 'Gradient'};
        }
      );
      expect(recorded.native.eligibility.isEligible).toBe(true);
      expect(new Set(Object.values(recorded.native.appearances)).size).toBe(2);
      const image = JSON.parse(assets.get(recorded.image!.hash)!) as {markup: string};
      for (const [colorScheme, expected] of [
        ['light', [255, 0, 0, 255]],
        ['dark', [0, 255, 0, 255]]
      ] as const) {
        await page.emulateMedia({colorScheme, contrast: 'no-preference', forcedColors: 'none'});
        await page.setContent(
          `<style>:root{color-scheme:light dark}</style><img src="data:image/svg+xml,${encodeURIComponent(image.markup)}">`
        );
        const pixel = await page.evaluate(async () => {
          const image = document.querySelector('img')!;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = 100;
          canvas.height = 100;
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          return Array.from(context.getImageData(50, 50, 1, 1).data);
        });
        expect(pixel).toEqual(expected);
      }
    } finally {
      await browser.close();
    }
  },
  NATIVE_CAPTURE_TIMEOUT_MS
);
