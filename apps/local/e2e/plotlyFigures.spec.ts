import {writeFile} from 'node:fs/promises';

import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';

/*
 * Types.
 */

type ScenePaint = {samples: number; redPixels: number; width: number; height: number; wasLost: boolean};
type NativeScene = {readonly staticMode?: boolean; readonly glplot?: {readonly canvas?: HTMLCanvasElement}};
type FigureColors = {
  readonly page: readonly string[];
  readonly traces: readonly string[];
  readonly gradient: readonly string[];
};
type ExpressFigure = 'express-default' | 'express-author' | 'scale-default' | 'scale-author';

/*
 * Constants.
 */

/** The first native chart also resolves its real packages and starts its language lane. */
const LOAD_MS = 180_000;
const PAINT_MS = 60_000;
const MIN_RED_PIXELS = 40;
const NOTEBOOK = `---
typerion: 1
title: Plotly figures
---

\`\`\`python {#scene}
from typerion.view import chart
import plotly.graph_objects as go

figure = go.Figure(go.Scatter3d(
    x=[0, 1, 2, 3], y=[0, 1, 0, 1], z=[0, 1, 2, 3],
    mode='markers', marker={'size': 16, 'color': '#ff0000'}))
figure.update_layout(scene={'bgcolor': 'white'}, paper_bgcolor='white')
chart(figure, alt='Red three-dimensional points')
\`\`\`

\`\`\`python {#express-default}
from typerion.view import chart
import pandas as pd
import plotly.express as px

data = pd.DataFrame({'x': [1, 2, 3, 4], 'y': [2, 4, 3, 5], 'kind': ['A', 'A', 'B', 'B']})
chart(px.scatter(data, x='x', y='y', color='kind'), alt='Default Express colors')
\`\`\`

\`\`\`python {#express-author}
from typerion.view import chart
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go

data = pd.DataFrame({'x': [1, 2, 3, 4], 'y': [2, 4, 3, 5], 'kind': ['A', 'A', 'B', 'B']})
author = go.layout.Template(layout={'colorway': ['navy', 'gold']})
chart(px.scatter(data, x='x', y='y', color='kind', template=author), alt='Authored Express colors')
\`\`\`

\`\`\`python {#scale-default}
from typerion.view import chart
import pandas as pd
import plotly.express as px

data = pd.DataFrame({'x': [1, 2, 3, 4], 'y': [2, 4, 3, 5], 'weight': [0, 1, 2, 3]})
chart(px.scatter(data, x='x', y='y', color='weight'), alt='Default Express scale')
\`\`\`

\`\`\`python {#scale-author}
from typerion.view import chart
import pandas as pd
import plotly.express as px

data = pd.DataFrame({'x': [1, 2, 3, 4], 'y': [2, 4, 3, 5], 'weight': [0, 1, 2, 3]})
chart(px.scatter(data, x='x', y='y', color='weight', color_continuous_scale=['white', 'black']), alt='Authored Express scale')
\`\`\`

\`\`\`r {#pie}
library(plotly)
typerion::chart(plot_ly(labels = c('North', 'South'), values = c(2, 3), type = 'pie', textinfo = 'label+value'), alt = 'Regional shares')
\`\`\`

\`\`\`r {#flow}
library(plotly)
typerion::chart(plot_ly(type = 'sankey', node = list(label = c('Source', 'Middle', 'End')), link = list(source = c(0, 1), target = c(1, 2), value = c(4, 7))))
\`\`\`

\`\`\`toml {.lock}
[pypi]
plotly = { version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3" }

[cran]
plotly = { version = "4.12.1", sha256 = "771184a397887c6336f1cb6c35e0f1e8e4c781e0eaad26413b8de7c27044d5da" }
\`\`\`
`;

/*
 * Tests.
 */

test('native Python and R Plotly figures paint under display CSP and retain their data', async ({
  page
}, testInfo) => {
  test.setTimeout(4 * LOAD_MS);
  await page.addInitScript(observeScenePaint, MIN_RED_PIXELS);
  await openNotebookText(page, 'plotly.typerion.md', NOTEBOOK);
  const displayResponse = page.waitForResponse(
    response => new URL(response.url()).pathname === '/display.html'
  );
  await runCell(page, 'scene');
  const policy = (await displayResponse).headers()['content-security-policy'];
  if (policy === undefined) {
    throw new Error('The actual display response sent no CSP.');
  }
  expect(policy).not.toContain("'unsafe-eval'");

  const frame = page.locator('iframe[title="Figure of cell scene"]');
  const scene = page.frameLocator('iframe[title="Figure of cell scene"]');
  const canvas = scene.locator('.gl-container canvas:visible').first();
  await expect(canvas).toBeVisible({timeout: LOAD_MS});
  await canvas.scrollIntoViewIfNeeded();
  await expect
    .poll(
      async () => {
        return canvas.evaluate(
          element => (Reflect.get(element, 'typerionScenePaint') as ScenePaint | undefined)?.redPixels ?? 0
        );
      },
      {timeout: PAINT_MS}
    )
    .toBeGreaterThanOrEqual(MIN_RED_PIXELS);
  const native = await canvas.evaluate(element => {
    const plot = element.closest('.js-plotly-plot') as unknown as {
      readonly _fullLayout?: {readonly scene?: {readonly _scene?: NativeScene}};
    } | null;
    const drawn = plot?._fullLayout?.scene?._scene;
    return {
      staticMode: drawn?.staticMode,
      canvasMatches: drawn?.glplot?.canvas === element,
      connected: element.isConnected,
      bounds: element.getBoundingClientRect().toJSON(),
      paint: Reflect.get(element, 'typerionScenePaint') as ScenePaint | undefined
    };
  });
  expect(native.staticMode).toBe(false);
  expect(native.canvasMatches).toBe(true);
  expect(native.connected).toBe(true);
  expect(native.paint?.wasLost).toBe(false);
  const capture: {image?: Buffer; pixels?: {count: number; bounds: number[]; width: number; height: number}} =
    {};
  await expect
    .poll(
      async () => {
        const image = await canvas.screenshot();
        const pixels = await page.evaluate(async encoded => {
          const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], {type: 'image/png'}));
          const surface = document.createElement('canvas');
          surface.width = bitmap.width;
          surface.height = bitmap.height;
          const context = surface.getContext('2d');
          if (context === null) {
            throw new Error('Could not inspect the displayed scene screenshot.');
          }
          context.drawImage(bitmap, 0, 0);
          bitmap.close();
          const imageData = context.getImageData(0, 0, surface.width, surface.height).data;
          let count = 0;
          let left = surface.width;
          let top = surface.height;
          let right = -1;
          let bottom = -1;
          for (let offset = 0; offset < imageData.length; offset += 4) {
            if (imageData[offset] <= 180 || imageData[offset + 1] >= 80 || imageData[offset + 2] >= 80) {
              continue;
            }
            const index = offset / 4;
            const x = index % surface.width;
            const y = Math.floor(index / surface.width);
            count += 1;
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x);
            bottom = Math.max(bottom, y);
          }
          return {count, bounds: [left, top, right, bottom], width: surface.width, height: surface.height};
        }, image.toString('base64'));
        capture.image = image;
        capture.pixels = pixels;
        return pixels.count;
      },
      {timeout: PAINT_MS, message: 'The visible 3D canvas must contain actual red marker geometry'}
    )
    .toBeGreaterThan(MIN_RED_PIXELS);
  if (capture.image === undefined || capture.pixels === undefined) {
    throw new Error('The painted scene was not captured.');
  }
  expect(capture.pixels.bounds[2]).toBeGreaterThan(capture.pixels.bounds[0]);
  expect(capture.pixels.bounds[3]).toBeGreaterThan(capture.pixels.bounds[1]);
  await writeFile(testInfo.outputPath('scene-canvas.png'), capture.image);
  await writeFile(
    testInfo.outputPath('scene-evidence.json'),
    JSON.stringify({policy, frame: await frame.boundingBox(), native, screenshot: capture.pixels}, null, 2)
  );

  await expectExpressFigures(page);

  await runCell(page, 'pie');
  const pie = page.frameLocator('iframe[title="Figure of cell pie"]');
  await expect(pie.locator('.pielayer .slice path')).toHaveCount(2, {timeout: LOAD_MS});
  await expect(pie.locator('.pielayer')).toContainText('North');
  await expect(pie.locator('.pielayer')).toContainText('South');
  await page.getByRole('button', {name: 'Show data', exact: true}).last().click();
  const pieTable = page.getByRole('table').filter({hasText: 'North'});
  await expect(pieTable.getByRole('row').filter({hasText: 'North'})).toContainText('2');
  await expect(pieTable.getByRole('row').filter({hasText: 'South'})).toContainText('3');
  await page.getByRole('button', {name: 'Hide data', exact: true}).click();

  await runCell(page, 'flow');
  const flow = page.frameLocator('iframe[title="Figure of cell flow"]');
  await expect(flow.locator('.sankey-link')).toHaveCount(2, {timeout: LOAD_MS});
  await expect(flow.locator('.sankey-node')).toHaveCount(3);
  await expect(flow.locator('.sankey')).toContainText('Middle');
  await page.getByRole('button', {name: 'Show data', exact: true}).last().click();
  const flowTable = page.getByRole('table').filter({hasText: 'Source'});
  await expect(flowTable.getByRole('row').nth(1).getByRole('cell')).toHaveText(['Source', 'Middle', '4']);
  await expect(flowTable.getByRole('row').nth(2).getByRole('cell')).toHaveText(['Middle', 'End', '7']);
});

/*
 * Helpers.
 */

/** @sideEffect Runs one native cell through the app's actual control. */
async function runCell(page: Page, name: string): Promise<void> {
  await page.getByRole('button', {name: `Run cell ${name}`, exact: true}).click();
}

/** The real marks and colorbar, normalized by the browser rather than by a copied color parser. */
function readFigureColors(root: Element): FigureColors {
  const context = root.ownerDocument.createElement('canvas').getContext('2d');
  if (context === null) {
    throw new Error('The color proof needs the browser color parser.');
  }
  const normalize = (ink: string): string => {
    if (!CSS.supports('color', ink)) {
      throw new Error(`The chart supplied no valid ink: ${ink}`);
    }
    context.fillStyle = ink;
    return context.fillStyle;
  };
  const style = getComputedStyle(root);
  const page = [1, 2].map(index => normalize(style.getPropertyValue(`--ts-chart-${index}`)));
  const traces = [...root.querySelectorAll('.scatterlayer .trace')].map(trace => {
    const point = trace.querySelector('path.point');
    if (point === null) {
      throw new Error('A scatter trace has no visible point.');
    }
    return normalize(getComputedStyle(point).fill);
  });
  const gradient: string[] = [];
  const colorbar = root.querySelector('.colorbar .cbfill');
  if (colorbar !== null) {
    const target = /#([^)"']+)/.exec(getComputedStyle(colorbar).fill)?.[1];
    const stops = root.ownerDocument.getElementById(target ?? '');
    if (stops === null) {
      throw new Error('The real colorbar has no gradient.');
    }
    for (const stop of stops.querySelectorAll('stop')) {
      gradient.push(normalize(getComputedStyle(stop).stopColor));
    }
  }
  return {page, traces, gradient};
}

/** @sideEffect Observes native default-framebuffer paint without drawing or changing GL state. */
function observeScenePaint(minimum: number): void {
  const observed = new WeakSet<WebGLRenderingContext | WebGL2RenderingContext>();
  const getContext: unknown = Object.getOwnPropertyDescriptor(
    HTMLCanvasElement.prototype,
    'getContext'
  )?.value;
  if (typeof getContext !== 'function') {
    throw new Error('The native canvas context method is missing.');
  }
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    const context = Reflect.apply(getContext, this, args);
    if (
      (context instanceof WebGLRenderingContext || context instanceof WebGL2RenderingContext) &&
      !observed.has(context)
    ) {
      observed.add(context);
      observe(this, context);
    }
    return context;
  } as typeof HTMLCanvasElement.prototype.getContext;

  function observe(canvas: HTMLCanvasElement, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    const reading: ScenePaint = {samples: 0, redPixels: 0, width: 0, height: 0, wasLost: false};
    Reflect.set(canvas, 'typerionScenePaint', reading);
    canvas.addEventListener('webglcontextlost', () => {
      reading.wasLost = true;
    });
    const pixels = {buffer: new Uint8Array(0), isQueued: false};
    const clear = gl.clear.bind(gl);
    gl.clear = function (mask: number): void {
      clear(mask);
      if (
        gl.getParameter(gl.FRAMEBUFFER_BINDING) !== null ||
        !canvas.isConnected ||
        canvas.closest('[data-plotly-figure]') === null ||
        pixels.isQueued ||
        reading.redPixels >= minimum
      ) {
        return;
      }
      pixels.isQueued = true;
      queueMicrotask(() => {
        pixels.isQueued = false;
        if (!checkCanReadFrame(canvas, gl)) {
          return;
        }
        readFrame(gl, reading, pixels);
      });
    };
  }

  function checkCanReadFrame(
    canvas: HTMLCanvasElement,
    gl: WebGLRenderingContext | WebGL2RenderingContext
  ): boolean {
    return (
      canvas.isConnected &&
      canvas.closest('[data-plotly-figure]') !== null &&
      !gl.isContextLost() &&
      gl.getParameter(gl.FRAMEBUFFER_BINDING) === null
    );
  }

  /** @sideEffect Samples only the native default framebuffer and retains its paint evidence. */
  function readFrame(
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    reading: ScenePaint,
    pixels: {buffer: Uint8Array<ArrayBuffer>}
  ): void {
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    if (width === 0 || height === 0) {
      return;
    }
    const size = width * height * 4;
    if (pixels.buffer.length !== size) {
      pixels.buffer = new Uint8Array(size);
    }
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels.buffer);
    reading.samples += 1;
    reading.width = width;
    reading.height = height;
    reading.redPixels = Math.max(reading.redPixels, countRedPixels(pixels.buffer));
  }

  function countRedPixels(pixels: Uint8Array): number {
    let count = 0;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if (
        pixels[offset] > 180 &&
        pixels[offset + 1] < 80 &&
        pixels[offset + 2] < 80 &&
        pixels[offset + 3] > 0
      ) {
        count += 1;
      }
    }
    return count;
  }
}

/** @sideEffect Runs real Express producers and inspects their native SVG colors. */
async function expectExpressFigures(page: Page): Promise<void> {
  const names: readonly ExpressFigure[] = [
    'express-default',
    'express-author',
    'scale-default',
    'scale-author'
  ];
  for (const name of names) {
    await runCell(page, name);
    const output = page.frameLocator(`iframe[title="Figure of cell ${name}"]`).locator('[data-display]');
    await expect(output.locator('.scatterlayer path.point')).toHaveCount(4, {timeout: LOAD_MS});
    await expect(output.locator('.scatterlayer path.point').first()).toBeVisible();
    if (name.startsWith('scale-')) {
      await expect(output.locator('.colorbar .cbfill')).toBeVisible();
    }
    expectExpressPalette(name, await output.evaluate(readFigureColors));
  }
}

function expectExpressPalette(name: ExpressFigure, colors: FigureColors): void {
  switch (name) {
    case 'express-default': {
      expect(colors.traces).toEqual(colors.page);
      return;
    }
    case 'express-author': {
      expect(colors.traces).toEqual(['#000080', '#ffd700']);
      return;
    }
    case 'scale-default': {
      expect(colors.gradient).toHaveLength(9);
      expect(colors.gradient[0]).toBe('#440154');
      expect(colors.gradient.at(-1)).toBe('#fde725');
      return;
    }
    case 'scale-author': {
      expect(colors.gradient).toEqual(['#ffffff', '#000000']);
      return;
    }
  }
}
