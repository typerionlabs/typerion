import {expect, test} from 'vite-plus/test';

import {computeLuaImage} from '#/sandbox/lua/luaImage.ts';

const SVG = '<svg viewBox="0 0 2 3"><circle r="1"/></svg>';

test.each([
  `data:image/svg+xml,${encodeURIComponent(SVG)}`,
  `data:image/svg+xml;base64,${btoa(SVG)}`,
  new TextEncoder().encode(`${' '.repeat(20)}${SVG}`)
])('decodes an SVG image source without treating it as raster data', async source => {
  expect(await computeLuaImage(source)).toMatchObject({kind: 'svg', markup: expect.stringContaining(SVG)});
});

test.each([17, new Uint8Array([1, 2, 3]), 'data:image/png;base64,%%%%'])(
  'refuses invalid image source %s',
  async source => {
    await expect(computeLuaImage(source)).rejects.toThrow();
  }
);
