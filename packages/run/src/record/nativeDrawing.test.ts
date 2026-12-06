import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';

import {readSandboxFile} from '@typerionlabs/runtime/pages';
import {CHART_FONT_FACES, CHART_FONT_FAMILY} from '@typerionlabs/runtime/theme';
import {chromium} from 'playwright-core';
import type {Page} from 'playwright-core';
import {expect, test} from 'vite-plus/test';

import {compareDrawnContent} from '#/record/drawnContent.ts';
import {classifyDrawing, recordNativeDrawing} from '#/record/nativeDrawing.ts';

/*
 * Constants.
 */

const FIXED = {width: 640, height: 220, mark: 'line', encoding: {x: {field: 'x', type: 'quantitative'}}};
const NATIVE_CAPTURE_TIMEOUT_MS = 60_000;
const MAX_PICTURE_BYTES = 256 * 1024;

/** The source serves the first face registration and one captured copy. */
const FONT_SOURCE_READS = 2;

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
      const page = await browser.newPage();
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
          return {frame: page.mainFrame(), description: 'Gradient', resize: resizeBodyOf(page)};
        },
        {isEligible: false, reason: 'unverified-execution'}
      );
      expect(recorded.native.eligibility.isEligible).toBe(true);
      expect(new Set(Object.values(recorded.native.appearances ?? {})).size).toBe(2);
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

test('native font capture reuses its routed snapshot across appearances', async () => {
  const server = createServer((_request, response) => response.writeHead(403).end());
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The font fixture did not open a local port.');
  }
  const origin = `http://127.0.0.1:${address.port}`;
  const face = CHART_FONT_FACES[0]!;
  const font = readSandboxFile(face.path)!;
  const browser = await chromium.launch({headless: true});
  const fontReads = new Map<string, number>();
  try {
    const page = await browser.newPage();
    await page.context().route(`${origin}/**`, async route => {
      const pathname = new URL(route.request().url()).pathname;
      if (CHART_FONT_FACES.some(face => face.path === pathname)) {
        const reads = (fontReads.get(pathname) ?? 0) + 1;
        fontReads.set(pathname, reads);
        if (reads > FONT_SOURCE_READS) {
          await route.fulfill({status: 429, body: 'The font source allowance is spent.'});
          return;
        }
        const file = readSandboxFile(pathname)!;
        await route.fulfill({contentType: file.contentType, body: file.content});
        return;
      }
      await route.fulfill({
        contentType: 'text/html',
        body: `<style>@font-face{font-family:'${CHART_FONT_FAMILY}';font-weight:400;src:url('${face.path}')}</style><div data-display><svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><text x="5" y="30" font-family="${CHART_FONT_FAMILY}" font-weight="400">Route</text></svg></div>`
      });
    });
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    const recorded = await recordNativeDrawing(
      page,
      JSON.stringify({...FIXED, width: 'container'}),
      new Map(),
      async () => ({frame: page.mainFrame(), description: 'Routed font', resize: resizeBodyOf(page)})
    );
    expect(recorded.native.fonts).toEqual([
      {
        family: CHART_FONT_FAMILY,
        weight: face.weight,
        hash: createHash('sha256').update(font.content).digest('hex')
      }
    ]);
    expect(recorded.native.eligibility).toEqual({isEligible: false, reason: 'responsive-layout'});
    expect(await page.evaluate(async path => (await fetch(path)).status, face.path)).toBe(429);
  } finally {
    await browser.close();
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
});

test(
  'scaled chart titles retain computed text rendering in native pictures',
  async () => {
    const browser = await chromium.launch({headless: true});
    try {
      const page = await browser.newPage();
      await page.route('http://drawing.test/**', async route => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === '/') {
          await route.fulfill({contentType: 'text/html', body: '<!doctype html>'});
          return;
        }
        const font = readSandboxFile(pathname);
        if (font === undefined) {
          throw new Error(`The chart fixture has no font at ${pathname}.`);
        }
        await route.fulfill({contentType: font.contentType, body: font.content});
      });
      await page.goto('http://drawing.test/');
      const fontCss = CHART_FONT_FACES.map(
        face =>
          `@font-face{font-family:'${CHART_FONT_FAMILY}';font-weight:${face.weight};src:url('${face.path}')}`
      ).join('');
      const recorded = await recordNativeDrawing(page, JSON.stringify(FIXED), new Map(), async width => {
        await page.setViewportSize({width: Math.ceil(width), height: 300});
        await page.setContent(`<!doctype html><style>
${fontCss}
body{box-sizing:border-box;margin:0;padding:12px;width:${width}px}
svg{display:block;max-width:100%;height:auto;margin-inline:auto;text-rendering:geometricPrecision}
</style><div data-display>
<svg xmlns="http://www.w3.org/2000/svg" width="696" height="247" viewBox="0 0 696 247">
<text x="363" y="15" text-anchor="middle" font-family="${CHART_FONT_FAMILY}" font-size="13px" font-weight="bold">Planets found since 2005</text>
<rect x="43" y="30" width="640" height="180" fill="steelblue"/>
</svg></div>`);
        await page.evaluate(() => document.fonts.ready);
        return {frame: page.mainFrame(), description: 'Planets found since 2005', resize: resizeBodyOf(page)};
      });
      expect(recorded.native.eligibility).toMatchObject({isEligible: true});
    } finally {
      await browser.close();
    }
  },
  NATIVE_CAPTURE_TIMEOUT_MS
);

test.each(['vector', 'raster'] as const)(
  'fixed SVG keeps its native viewport and chooses the smaller bounded %s picture',
  async representation => {
    const browser = await chromium.launch({headless: true});
    try {
      const page = await browser.newPage();
      const assets = new Map<string, string>();
      const repeats = representation === 'raster' ? 5000 : 1;
      const shapes = '<path d="M10 10H190V90H10Z" fill="currentColor"/>'.repeat(repeats);
      const recorded = await recordNativeDrawing(page, undefined, assets, async (width, appearance) => {
        await page.setViewportSize({width: Math.ceil(width), height: 300});
        await page.emulateMedia({
          colorScheme: appearance.endsWith('dark') ? 'dark' : 'light',
          contrast: appearance.startsWith('more-') ? 'more' : 'no-preference',
          forcedColors: appearance.startsWith('forced-') ? 'active' : 'none'
        });
        await page.setContent(
          `<!doctype html><style>:root{color-scheme:light dark}body{box-sizing:border-box;margin:0;padding:12px;width:${width}px;color:light-dark(black,white)}svg{display:block;max-width:100%;height:auto;margin-inline:auto}</style><div data-display><svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">${shapes}</svg></div>`
        );
        return {frame: page.mainFrame(), description: 'Fixed figure', resize: resizeBodyOf(page)};
      });
      expect(
        recorded.native.eligibility,
        JSON.stringify(
          recorded.proofs
            .flatMap(proof => {
              const differences = compareDrawnContent(proof.first, proof.live);
              return differences.length === 0
                ? []
                : [
                    {
                      appearance: proof.appearance,
                      width: proof.width,
                      differences,
                      first: proof.first,
                      live: proof.live
                    }
                  ];
            })
            .slice(0, 2)
        )
      ).toMatchObject({isEligible: true});
      expect(recorded.native).toMatchObject({
        layout: 'fixed',
        envelope: {intrinsicWidth: 200, intrinsicHeight: 100}
      });
      const json = assets.get(recorded.image!.hash)!;
      expect(Buffer.byteLength(JSON.parse(json).markup)).toBeLessThanOrEqual(256 * 1024);
      expect(json.includes('data:image/png')).toBe(representation === 'raster');
      expect(assets.size).toBe(1);
      const refused = await recordNativeDrawing(
        page,
        undefined,
        assets,
        async () => ({
          frame: page.mainFrame(),
          description: 'Live data',
          resize: resizeBodyOf(page)
        }),
        {isEligible: false, reason: 'live-data'}
      );
      expect(refused.native.eligibility).toEqual({isEligible: false, reason: 'live-data'});
      expect(refused.image).toBeUndefined();
      expect(refused.native.appearances).toBeUndefined();
    } finally {
      await browser.close();
    }
  },
  NATIVE_CAPTURE_TIMEOUT_MS * 3
);

test(
  'a drawing that moves only between the fully proven widths is refused',
  async () => {
    const browser = await chromium.launch({headless: true});
    try {
      const page = await browser.newPage();
      const paint = (shift: string) => async (width: number) => {
        await page.setViewportSize({width: Math.ceil(width), height: 300});
        await page.setContent(
          `<!doctype html><style>body{box-sizing:border-box;margin:0;padding:12px;width:${width}px}svg{display:block;max-width:100%;height:auto;margin-inline:auto}${shift}</style><div data-display><svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><path d="M10 10H190V90H10Z"/></svg></div>`
        );
        return {frame: page.mainFrame(), description: 'Moving figure', resize: resizeBodyOf(page)};
      };
      const steady = await recordNativeDrawing(page, undefined, new Map(), paint(''));
      expect(steady.native.eligibility).toMatchObject({isEligible: true});
      // Between 450 and 650 px the live drawing leaves the centre the saved picture keeps.
      const moving = await recordNativeDrawing(
        page,
        undefined,
        new Map(),
        paint('@media (min-width:450px) and (max-width:650px){svg{margin-inline:0}}')
      );
      expect(moving.native.eligibility).toEqual({isEligible: false, reason: 'drawing-mismatch'});
      expect(moving.image).toBeUndefined();
    } finally {
      await browser.close();
    }
  },
  NATIVE_CAPTURE_TIMEOUT_MS
);

test.each(['image', 'paint-server'])('an external SVG %s remains pending', async resource => {
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    const assets = new Map<string, string>();
    const content =
      resource === 'image'
        ? '<image href="/original.png" width="200" height="100"/>'
        : '<rect width="200" height="100" fill="url(/original.svg#paint)"/>';
    const recorded = await recordNativeDrawing(page, undefined, assets, async width => {
      await page.setViewportSize({width: Math.ceil(width), height: 300});
      await page.setContent(
        `<!doctype html><style>body{box-sizing:border-box;margin:0;padding:12px;width:${width}px}svg{display:block;max-width:100%;height:auto;margin-inline:auto}</style><div data-display><svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">${content}</svg></div>`
      );
      return {frame: page.mainFrame(), description: 'Remote original', resize: resizeBodyOf(page)};
    });
    expect(recorded.native.eligibility).toEqual({isEligible: false, reason: 'live-data'});
    expect(recorded.image).toBeUndefined();
    expect(assets.size).toBe(0);
  } finally {
    await browser.close();
  }
});

test('a paint server named by the frame’s own address records as a fragment, without that origin', async () => {
  const address =
    'http://figures.localhost:9581/display.html?parent=http%3A%2F%2F127.0.0.1%3A9580&theme=light';
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    const assets = new Map<string, string>();
    const recorded = await recordNativeDrawing(page, undefined, assets, async (width, appearance) => {
      await page.setViewportSize({width: Math.ceil(width), height: 300});
      await page.emulateMedia({
        colorScheme: appearance.endsWith('dark') ? 'dark' : 'light',
        contrast: appearance.startsWith('more-') ? 'more' : 'no-preference',
        forcedColors: appearance.startsWith('forced-') ? 'active' : 'none'
      });
      await page.unroute(address);
      await page.route(address, route =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><style>body{box-sizing:border-box;margin:0;padding:12px;width:${width}px}svg{display:block;max-width:100%;height:auto;margin-inline:auto}</style><div data-display><svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100" style="forced-color-adjust:none"><defs><linearGradient id="gradient_0"><stop stop-color="red"/><stop offset="1" stop-color="red"/></linearGradient></defs><rect width="200" height="100" fill="url(${address.replaceAll('&', '&amp;')}#gradient_0)"/></svg></div>`
        })
      );
      await page.goto(address);
      return {frame: page.mainFrame(), description: 'Gradient legend', resize: resizeBodyOf(page)};
    });
    expect(recorded.native.eligibility).toMatchObject({isEligible: true});
    expect(assets.size).toBeGreaterThan(0);
    for (const json of assets.values()) {
      expect(json).not.toMatch(/localhost|127\.0\.0\.1|:\/\/[^/"]*:\d/u);
    }
  } finally {
    await browser.close();
  }
});

test(
  'an oversized picture retains its fixed reservation without optional image bytes',
  async () => {
    const browser = await chromium.launch({headless: true});
    try {
      const page = await browser.newPage();
      const texture = {width: 384, height: 256};
      const png = await page.evaluate(texture => {
        const canvas = document.createElement('canvas');
        canvas.width = texture.width;
        canvas.height = texture.height;
        const context = canvas.getContext('2d')!;
        const pixels = context.createImageData(texture.width, texture.height);
        for (let index = 0; index < pixels.data.length; index += 1) {
          pixels.data[index] = index % 4 === 3 ? 255 : Math.abs(Math.sin(index * index) * 255);
        }
        context.putImageData(pixels, 0, 0);
        return canvas.toDataURL('image/png');
      }, texture);
      expect(Buffer.byteLength(png)).toBeGreaterThan(MAX_PICTURE_BYTES);
      await page.setContent(
        `<!doctype html><style>body{box-sizing:border-box;margin:0;padding:12px}svg{display:block;max-width:100%;height:auto;margin-inline:auto}</style><div data-display><svg xmlns="http://www.w3.org/2000/svg" width="${texture.width}" height="${texture.height}" viewBox="0 0 ${texture.width} ${texture.height}"><image href="${png}" width="${texture.width}" height="${texture.height}"/></svg></div>`
      );
      const assets = new Map<string, string>();
      const recorded = await recordNativeDrawing(page, undefined, assets, async width => {
        await page.setViewportSize({width: Math.ceil(width), height: 800});
        await page.evaluate(width => {
          document.body.style.width = `${width}px`;
        }, width);
        return {frame: page.mainFrame(), description: 'Dense image', resize: resizeBodyOf(page)};
      });
      expect(
        recorded.native,
        JSON.stringify(
          recorded.proofs
            .map(proof => ({
              appearance: proof.appearance,
              width: proof.width,
              differences: compareDrawnContent(proof.first, proof.live)
            }))
            .filter(proof => proof.differences.length > 0)
            .slice(0, 1)
        )
      ).toMatchObject({
        layout: 'fixed',
        eligibility: {isEligible: false, reason: 'byte-budget'},
        envelope: {intrinsicWidth: texture.width, intrinsicHeight: texture.height}
      });
      expect(recorded.image).toBeUndefined();
      expect(assets.size).toBe(0);
    } finally {
      await browser.close();
    }
  },
  NATIVE_CAPTURE_TIMEOUT_MS
);

/*
 * Helpers.
 */

/** Lays `page`'s body out again at a width, as a reader's resized window would. */
function resizeBodyOf(page: Page): (width: number) => Promise<void> {
  return async width => {
    await page.setViewportSize({width: Math.ceil(width), height: page.viewportSize()?.height ?? 300});
    await page.evaluate(width => {
      document.body.style.width = `${width}px`;
    }, width);
  };
}
