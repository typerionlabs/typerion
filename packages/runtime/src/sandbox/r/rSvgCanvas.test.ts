import {Script} from 'node:vm';

import {describe, expect, it} from 'vitest';

import {computeSvgCanvasScript} from '#/sandbox/r/rSvgCanvas.ts';

/*
 * Types.
 */

type Rect = readonly [number, number, number, number];

/** What the canvas device calls on its context, as a test plays it. */
type DeviceContext = Record<string, unknown> & {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  readonly save: () => void;
  readonly restore: () => void;
  readonly beginPath: () => void;
  readonly rect: (x: number, y: number, w: number, h: number) => void;
  readonly clip: () => void;
  readonly moveTo: (x: number, y: number) => void;
  readonly lineTo: (x: number, y: number) => void;
  readonly arc: (x: number, y: number, r: number, start: number, end: number, isCounter: boolean) => void;
  readonly fill: (rule?: string) => void;
  readonly stroke: () => void;
  readonly fillRect: (x: number, y: number, w: number, h: number) => void;
  readonly strokeRect: (x: number, y: number, w: number, h: number) => void;
  readonly clearRect: (x: number, y: number, w: number, h: number) => void;
  readonly translate: (x: number, y: number) => void;
  readonly rotate: (angle: number) => void;
  readonly fillText: (text: string, x: number, y: number) => void;
  readonly measureText: (text: string) => {
    readonly width: number;
    readonly actualBoundingBoxAscent: number;
    readonly actualBoundingBoxDescent: number;
  };
};

/** webR's Worker as the script reads it, played by fakes, and the handle the script leaves there. */
type DeviceScope = {
  readonly Module: {readonly webr: {readonly canvas: Record<string, unknown>}};
  readonly OffscreenCanvas: unknown;
  readonly FontFace: unknown;
  readonly fonts: {readonly add: (face: unknown) => unknown};
  typerionSvg?: {
    readonly arm: () => void;
    readonly take: (isInked: boolean) => string;
    readonly fontState: () => string;
  };
};

/*
 * Constants.
 */

/** A page 100 by 50 points, which the device draws at twice its size. */
const PAGE: Rect = [0, 0, 200, 100];

const BLACK = 'rgba(0, 0, 0, 1)';

/** The page webR's Worker runs under, whose origin serves the chart font. */
const BASE = 'http://sandbox.test/runtime.html';

const MONO_STACK = "Menlo, Consolas, 'Liberation Mono', 'Courier New', monospace";

/*
 * Tests.
 */

describe('the SVG canvas', () => {
  it('writes the page in R units, a bordered rectangle as one element, and black as the ink', () => {
    const {ctx, take} = openDevice();
    ctx.fillStyle = 'rgba(70, 130, 180, 0.5)';
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 2;
    ctx.fillRect(20, 20, 40, -10);
    ctx.strokeRect(20, 20, 40, -10);
    expect(take(true)).toContain(
      '<rect x="10" y="5" width="20" height="5" fill="#4682b4" fill-opacity="0.5" stroke="currentColor" stroke-width="0.75"/>'
    );
    expect(take(true)).toMatch(/^<svg [^>]*width="100pt" height="50pt" viewBox="0 0 100 50"/);
    expect(take(false)).toContain('stroke="#000000"');
  });

  it("writes a word as text in R's units, measured at that size, rotated about where it starts", () => {
    const {ctx, take, measured} = openDevice();
    ctx.fillStyle = BLACK;
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('東京 <&>', 40, 60);
    ctx.save();
    ctx.translate(20, 80);
    ctx.rotate(-Math.PI / 2);
    ctx.font = ' 20px mono';
    ctx.fillText('y', 0, 0);
    ctx.restore();
    const svg = take(true);
    expect(svg).toContain(
      '<text x="20" y="30" font-weight="bold" font-size="12" fill="currentColor" textLength="30">東京 &lt;&amp;&gt;</text>'
    );
    expect(svg).toContain(
      `<text x="10" y="40" transform="rotate(-90 10 40)" font-family="${MONO_STACK}" font-size="10" fill="currentColor" textLength="5">y</text>`
    );
    expect(measured).toEqual(['東京 <&>', 'y']);
  });

  it('measures a character R asks for by its negated code point as that character', () => {
    const {ctx, measured} = openDevice();
    const asked = String.fromCharCode(0x10000 - 'α'.codePointAt(0)!);
    const metrics = ctx.measureText(asked);
    expect([metrics.actualBoundingBoxAscent, metrics.actualBoundingBoxDescent, metrics.width]).toEqual([
      14, 4, 10
    ]);
    expect(measured).toEqual(['α', 'α', 'α']);
    // A word's width is asked as itself.
    expect(ctx.measureText('北').width).toBe(10);
    expect(measured.at(-1)).toBe('北');
  });

  it("clips a panel's shapes to it and leaves the whole page unclipped", () => {
    const {ctx, take} = openDevice();
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 2;
    const clips: readonly Rect[] = [PAGE, [20, 20, 100, 40], PAGE];
    for (const clip of clips) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(...clip);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(200, 100);
      ctx.stroke();
      ctx.restore();
    }
    const line = '<path d="M0 0L100 50" fill="none" stroke="currentColor" stroke-width="0.75"/>';
    expect(take(true)).toContain(
      `<defs><clipPath id="c1"><rect x="10" y="10" width="50" height="20"/></clipPath></defs><g aria-hidden="true">${line}<g clip-path="url(#c1)">${line}</g>${line}</g>`
    );
  });

  it('writes a filled and stroked circle as one element, and only the last page', () => {
    const {ctx, take} = openDevice();
    ctx.fillStyle = BLACK;
    ctx.fillText('first page', 0, 10);
    ctx.clearRect(...PAGE);
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(20, 20, 6, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.stroke();
    const svg = take(true);
    expect(svg).toContain(
      '<circle cx="10" cy="10" r="3" fill="currentColor" stroke="currentColor" stroke-width="0.75"/>'
    );
    expect(svg).not.toContain('first page');
  });
});

describe('the chart font in the Worker', () => {
  it('loads each face, and says when it is ready', async () => {
    const {added, fontState} = openDevice();
    expect(added).toEqual([
      "url('http://sandbox.test/fonts/typerion-sans-latin-400.woff2')",
      "url('http://sandbox.test/fonts/typerion-sans-latin-600.woff2')"
    ]);
    expect(fontState()).toBe('loading');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(fontState()).toBe('ready');
  });

  it("says why it didn't load", async () => {
    const {fontState} = openDevice(Promise.reject(new Error('404')));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(fontState()).toBe("The chart font didn't load: Error: 404");
  });
});

describe('computeSvgCanvasScript', () => {
  it('is a script that stands alone, as webR runs it, with the font files at whole URLs', () => {
    const script = computeSvgCanvasScript(BASE);
    expect(() => new Script(script)).not.toThrow();
    expect(script).toContain('"url":"http://sandbox.test/fonts/typerion-sans-latin-400.woff2"');
  });
});

/*
 * Helpers.
 */

/**
 * Runs the script webR's Worker runs, against a scope of fakes as its global, and opens a device on
 * it, as `webr::canvas` does.
 * The fake measures each character as 5 pixels wide, and the measured text as `measured` lists it.
 */
function openDevice(loading: Promise<unknown> = Promise.resolve()) {
  const measured: string[] = [];
  const added: string[] = [];
  const scope: DeviceScope = {
    Module: {webr: {canvas: {}}},
    OffscreenCanvas: class {
      getContext() {
        return {
          font: '',
          measureText(text: string) {
            measured.push(text);
            return {width: text.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2};
          }
        };
      }
    },
    FontFace: class {
      readonly source: string;
      constructor(_family: string, source: string) {
        this.source = source;
      }
      load() {
        return loading;
      }
    },
    fonts: {add: (face: unknown) => added.push((face as {source: string}).source)}
  };
  new Script(computeSvgCanvasScript(BASE)).runInNewContext(scope);
  scope.typerionSvg?.arm();
  const entry = scope.Module.webr.canvas['3'] as {ctx: DeviceContext};
  entry.ctx.clearRect(...PAGE);
  return {
    ctx: entry.ctx,
    measured,
    added,
    take: (isInked: boolean) => scope.typerionSvg?.take(isInked) ?? '',
    fontState: () => scope.typerionSvg?.fontState()
  };
}
