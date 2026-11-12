/*
 * R's charts as SVG with real text. webR's canvas device draws through a 2D context it looks up by the
 * device's number, so a context of Typerion's own, put in that place, takes every shape and word R
 * draws and writes them as SVG. The words stay text, so any script draws in the reader's fonts, a
 * reader can select them, and R measures each in the chart font, loaded in the Worker, which the page
 * draws it in. It runs in webR's Worker, sent there as this function's source, so it reads nothing
 * from outside its own body. A canvas context is state each call changes, so the recorder keeps it in
 * variables of its own.
 */

import {CHART_FONT_FACES, CHART_FONT_FAMILY, CHART_FONT_STACK} from '#/theme.ts';

/*
 * Types.
 */

/** The font stacks a chart's words draw in, by R's family. */
type FontStacks = {readonly sans: string; readonly serif: string; readonly mono: string};

/** The chart font's family, and each of its faces by weight and its file's whole URL. */
type WorkerFont = {
  readonly family: string;
  readonly faces: readonly {readonly weight: string; readonly url: string}[];
};

/** What the function reads of the Worker's global scope, and the handle it leaves there. */
type CanvasScope = {
  readonly Module: {readonly webr: {canvas: Record<string, unknown>}};
  readonly OffscreenCanvas: new (width: number, height: number) => unknown;
  readonly FontFace?: new (
    family: string,
    source: string,
    descriptors: {readonly weight: string}
  ) => {readonly load: () => Promise<unknown>};
  readonly fonts?: {readonly add: (face: unknown) => unknown};
  typerionSvg?: {
    readonly arm: () => void;
    readonly take: (isInked: boolean) => string;
    /** `loading`, `ready`, or why the chart font failed to load. */
    readonly fontState: () => string;
  };
};

/*
 * Constants.
 */

/**
 * The font stacks a chart's words draw in. The chart font measures the same in a Worker's canvas as in
 * the page's SVG, at every size, where a system font's spacing changes with the size it draws at, which
 * only the page knows. Times and Times New Roman take the same widths, so a chart recorded on one system
 * fits on another.
 */
const FONT_STACKS: FontStacks = {
  sans: CHART_FONT_STACK,
  serif: "'Times New Roman', Times, serif",
  mono: "Menlo, Consolas, 'Liberation Mono', 'Courier New', monospace"
};

/*
 * Helpers.
 */

/**
 * The script that installs the context in webR's Worker,
 * which `webr::eval_js` runs, its font files under `base`.
 */
export function computeSvgCanvasScript(base: string): string {
  const font: WorkerFont = {
    family: CHART_FONT_FAMILY,
    faces: CHART_FONT_FACES.map(face => ({weight: face.weight, url: new URL(face.path, base).href}))
  };
  return `(${installSvgCanvas.toString()})(globalThis, ${JSON.stringify(FONT_STACKS)}, ${JSON.stringify(font)});`;
}

/**
 * Puts a recording context where webR's canvas device looks for its own. `typerionSvg.arm()` gives
 * the next canvas device opened a context of this function's, and `typerionSvg.take()` writes its
 * last page as SVG, in R's units, points from the top left. The device draws at twice its size, for a
 * sharp bitmap, so every length is halved. R's line widths count 1/96 inch, as Cairo's devices draw
 * them, where the canvas device counts points. It starts loading `font` into the Worker, and
 * `typerionSvg.fontState()` says when it has, since nothing may measure a word before then.
 * @sideEffect Replaces `scope.Module.webr.canvas` with a proxy, loads `font`, and writes `scope.typerionSvg`.
 */
function installSvgCanvas(scope: CanvasScope, stacks: FontStacks, font: WorkerFont): void {
  type Matrix = readonly [number, number, number, number, number, number];
  type Segment =
    | {readonly kind: 'move' | 'line'; readonly x: number; readonly y: number}
    | {readonly kind: 'close'}
    | {readonly kind: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number}
    | {readonly kind: 'circle'; readonly x: number; readonly y: number; readonly r: number};
  type Paint = {
    readonly color: string;
    readonly width?: number;
    readonly dash?: string;
    readonly cap?: string;
    readonly join?: string;
  };
  type Shape = {
    readonly clip: number;
    /** The path it paints, by its count and its geometry, or `undefined` for a word or an image. */
    readonly path: string | undefined;
    readonly markup: (fill: Paint | undefined, stroke: Paint | undefined, isInked: boolean) => string;
    fill?: Paint;
    stroke?: Paint;
    rule?: string;
  };
  type State = {
    fillStyle: string;
    strokeStyle: string;
    lineWidth: number;
    lineCap: string;
    lineJoin: string;
    miterLimit: number;
    font: string;
    imageSmoothingEnabled: boolean;
    dash: readonly number[];
    matrix: Matrix;
    clip: number;
  };
  type Measurer = {
    font: string;
    measureText: (text: string) => {
      readonly width: number;
      readonly actualBoundingBoxAscent: number;
      readonly actualBoundingBoxDescent: number;
    };
  };
  type Raster = {
    readonly width: number;
    readonly height: number;
    readonly getContext: (kind: '2d') => {
      readonly getImageData: (
        x: number,
        y: number,
        w: number,
        h: number
      ) => {readonly data: Uint8ClampedArray};
    };
  };

  /** A canvas length in R's units. */
  const HALF = 0.5;
  /** A canvas line width in R's units: halved, then R's 1/96 inch in points. */
  const LINE_SCALE = HALF * 0.75;
  const DEGREES_PER_RADIAN = 180 / Math.PI;
  const FONT_PATTERN = /^(.*?)\s*([\d.e+-]+)px (.*)$/;
  const COLOR_PATTERN = /^rgba\((\d+), (\d+), (\d+), ([\d.e+-]+)\)$/;
  const CODE_UNITS = 0x10000;
  /**
   * A code unit from here up is a negated code point below it, which covers Latin, Greek and the
   * symbols plotmath draws. A higher code point arrives as another character of its script, of much
   * the same size.
   */
  const NEGATED_FROM = 0x8000;
  const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
  /** An alpha drawn whole, which SVG needs no opacity for. */
  const OPAQUE = '1';
  /** The canvas's own font size, in pixels, for a font it can't read. */
  const DEFAULT_FONT_PX = 20;
  /** The stack each family R names draws in. Any other family leads the sans stack. */
  const STACK_BY_FAMILY = new Map<string, keyof FontStacks>([
    ['sans-serif', 'sans'],
    ['sans', 'sans'],
    ['Helvetica', 'sans'],
    ['Arial', 'sans'],
    ['serif', 'serif'],
    ['Times', 'serif'],
    ['mono', 'mono'],
    ['monospace', 'mono'],
    ['Courier', 'mono']
  ]);
  const measurer = (new scope.OffscreenCanvas(1, 1) as {getContext: (kind: '2d') => Measurer}).getContext(
    '2d'
  );
  let isArmed = false;
  let current: {readonly take: (isInked: boolean) => string} | undefined;
  let fontState = 'loading';
  const {FontFace, fonts} = scope;
  if (FontFace === undefined || fonts === undefined) {
    fontState = "This browser can't load a font in a Worker, which R's charts measure their words in.";
  } else {
    const faces = font.faces.map(
      face => new FontFace(font.family, `url('${face.url}')`, {weight: face.weight})
    );
    for (const face of faces) {
      fonts.add(face);
    }
    Promise.all(faces.map(face => face.load())).then(
      () => {
        fontState = 'ready';
      },
      (error: unknown) => {
        fontState = `The chart font didn't load: ${String(error)}`;
      }
    );
  }

  const entries = scope.Module.webr.canvas;
  scope.Module.webr.canvas = new Proxy(entries, {
    get(target, key) {
      if (typeof key !== 'string') {
        return undefined;
      }
      if (isArmed && !(key in target)) {
        isArmed = false;
        const recorder = createRecorder();
        current = recorder;
        // `capture` keeps the device from sending each page to the main thread as a bitmap.
        target[key] = {ctx: recorder.ctx, capture: 1};
      }
      return target[key];
    }
  });
  scope.typerionSvg = {
    arm: () => {
      isArmed = true;
      current = undefined;
    },
    take: isInked => current?.take(isInked) ?? '',
    fontState: () => fontState
  };

  function createRecorder() {
    let width = 0;
    let height = 0;
    let shapes: Shape[] = [];
    let clips: string[] = [];
    let path: Segment[] = [];
    let pathCount = 0;
    let heightAsked: string | undefined;
    const saved: State[] = [];
    const state: State = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      miterLimit: 10,
      font: '10px sans-serif',
      imageSmoothingEnabled: true,
      dash: [],
      matrix: IDENTITY,
      clip: 0
    };

    const methods = {
      setLineDash: (dash: readonly number[]) => {
        state.dash = [...dash];
      },
      save: () => {
        saved.push({...state});
      },
      restore: () => {
        const previous = saved.pop();
        if (previous !== undefined) {
          Object.assign(state, previous);
        }
      },
      translate: (x: number, y: number) => {
        const [a, b, c, d, e, f] = state.matrix;
        state.matrix = [a, b, c, d, e + a * x + c * y, f + b * x + d * y];
      },
      rotate: (angle: number) => {
        const [a, b, c, d, e, f] = state.matrix;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        state.matrix = [a * cos + c * sin, b * cos + d * sin, c * cos - a * sin, d * cos - b * sin, e, f];
      },
      scale: (x: number, y: number) => {
        const [a, b, c, d, e, f] = state.matrix;
        state.matrix = [a * x, b * x, c * y, d * y, e, f];
      },
      beginPath: () => {
        path = [];
        pathCount += 1;
      },
      moveTo: (x: number, y: number) => {
        path.push({kind: 'move', ...place(x, y)});
      },
      lineTo: (x: number, y: number) => {
        path.push({kind: 'line', ...place(x, y)});
      },
      closePath: () => {
        path.push({kind: 'close'});
      },
      rect: (x: number, y: number, w: number, h: number) => {
        path.push(placeRect(x, y, w, h));
      },
      arc: (x: number, y: number, r: number) => {
        path.push({kind: 'circle', ...place(x, y), r: r * HALF});
      },
      clip: () => {
        const [only] = path;
        if (only?.kind !== 'rect' || path.length > 1) {
          return;
        }
        if (only.x <= 0 && only.y <= 0 && only.x + only.w >= width && only.y + only.h >= height) {
          state.clip = 0;
          return;
        }
        const key = `<rect x="${write(only.x)}" y="${write(only.y)}" width="${write(only.w)}" height="${write(only.h)}"/>`;
        const known = clips.indexOf(key);
        state.clip = known === -1 ? clips.push(key) : known + 1;
      },
      fill: (rule?: string) => {
        paint('fill', path, rule);
      },
      stroke: () => {
        paint('stroke', path, undefined);
      },
      fillRect: (x: number, y: number, w: number, h: number) => {
        paint('fill', [placeRect(x, y, w, h)], undefined);
      },
      strokeRect: (x: number, y: number, w: number, h: number) => {
        paint('stroke', [placeRect(x, y, w, h)], undefined);
      },
      clearRect: (x: number, y: number, w: number, h: number) => {
        // A new page clears the whole canvas, and the SVG holds only the last.
        if (x === 0 && y === 0) {
          width = w * HALF;
          height = h * HALF;
          shapes = [];
          clips = [];
        }
      },
      measureText: (text: string) => {
        // R asks a character's height and width by its code point negated, which the device turns into
        // the code's 16-bit complement, so 'α' arrives as U+FC4F. Only a character's height is asked,
        // with its width right after, while a word's width is asked as itself.
        const code = text.length === 1 ? text.charCodeAt(0) : 0;
        const asked = code >= NEGATED_FROM ? String.fromCodePoint(CODE_UNITS - code) : text;
        const measure = (shown: string) => {
          measurer.font = computeFont(state.font).css;
          return measurer.measureText(shown);
        };
        const twice = (length: number) => length / HALF;
        return {
          get actualBoundingBoxAscent() {
            heightAsked = text;
            return twice(measure(asked).actualBoundingBoxAscent);
          },
          get actualBoundingBoxDescent() {
            heightAsked = text;
            return twice(measure(asked).actualBoundingBoxDescent);
          },
          get width() {
            const isCharacter = heightAsked === text;
            heightAsked = undefined;
            return twice(measure(isCharacter ? asked : text).width);
          }
        };
      },
      fillText: (text: string, x: number, y: number) => {
        const font = computeFont(state.font);
        measurer.font = font.css;
        const length = measurer.measureText(text).width;
        const at = place(x, y);
        const [a, b] = state.matrix;
        const angle = Math.atan2(b, a) * DEGREES_PER_RADIAN;
        const turn =
          Math.abs(angle) < 1e-6 ? '' : ` transform="rotate(${write(angle)} ${write(at.x)} ${write(at.y)})"`;
        const look = `${font.weight}${font.style}${font.family} font-size="${write(font.size)}"`;
        const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
        const color = state.fillStyle;
        shapes.push({
          clip: state.clip,
          path: undefined,
          markup: (_fill, _stroke, isInked) =>
            `<text x="${write(at.x)}" y="${write(at.y)}"${turn}${look}${writePaint('fill', {color}, isInked)} textLength="${write(length)}">${escaped}</text>`
        });
      },
      drawImage: (image: Raster, x: number, y: number, w: number, h: number) => {
        const pixels = image.getContext('2d').getImageData(0, 0, image.width, image.height).data;
        const [a, b, c, d, e, f] = state.matrix;
        const matrix = [a, b, c, d, e, f].map(value => write(value * HALF)).join(' ');
        const look = state.imageSmoothingEnabled ? '' : ' style="image-rendering:pixelated"';
        const href = `data:image/png;base64,${encodePng(pixels, image.width, image.height)}`;
        shapes.push({
          clip: state.clip,
          path: undefined,
          markup: () =>
            `<image transform="matrix(${matrix})" x="${write(x)}" y="${write(y)}" width="${write(w)}" height="${write(h)}" preserveAspectRatio="none"${look} href="${href}"/>`
        });
      }
    };
    // The device sets the context's style as its properties, which `save` and `restore` keep with the
    // rest of its state.
    const ctx = new Proxy(methods, {
      get: (target, key) => (key in target ? target[key as keyof typeof methods] : state[key as keyof State]),
      set: (_target, key, value) => {
        Object.assign(state, {[key]: value});
        return true;
      }
    });

    function place(x: number, y: number) {
      const [a, b, c, d, e, f] = state.matrix;
      return {x: (a * x + c * y + e) * HALF, y: (b * x + d * y + f) * HALF};
    }

    // A canvas takes a rectangle of negative size, as R draws one from its top, and SVG doesn't.
    function placeRect(x: number, y: number, w: number, h: number): Segment {
      const corner = place(Math.min(x, x + w), Math.min(y, y + h));
      return {kind: 'rect', x: corner.x, y: corner.y, w: Math.abs(w) * HALF, h: Math.abs(h) * HALF};
    }

    function computePaint(kind: 'fill' | 'stroke'): Paint {
      if (kind === 'fill') {
        return {color: state.fillStyle};
      }
      return {
        color: state.strokeStyle,
        width: state.lineWidth * LINE_SCALE,
        dash:
          state.dash.length === 0
            ? undefined
            : state.dash.map(length => write(length * LINE_SCALE)).join(' '),
        cap: state.lineCap,
        join: state.lineJoin
      };
    }

    // A shape filled, then stroked on the same path, as R draws a bordered one, is one element.
    function paint(kind: 'fill' | 'stroke', segments: readonly Segment[], rule: string | undefined) {
      const geometry = writeGeometry(segments);
      const key = `${pathCount}${geometry}`;
      const last = shapes.at(-1);
      if (last !== undefined && last.path === key && last[kind] === undefined) {
        last[kind] = computePaint(kind);
        return;
      }
      shapes.push({
        clip: state.clip,
        path: key,
        rule: rule === 'evenodd' ? ' fill-rule="evenodd"' : '',
        [kind]: computePaint(kind),
        markup: (fill, stroke, isInked) =>
          geometry.replace(
            '/>',
            `${fill === undefined ? ' fill="none"' : writePaint('fill', fill, isInked)}${writePaint('stroke', stroke, isInked)}/>`
          )
      });
    }

    function take(isInked: boolean): string {
      const defs =
        clips.length === 0
          ? ''
          : `<defs>${clips.map((rect, index) => `<clipPath id="c${index + 1}">${rect}</clipPath>`).join('')}</defs>`;
      let body = '';
      let open = 0;
      for (const shape of shapes) {
        if (shape.clip !== open) {
          body += `${open === 0 ? '' : '</g>'}${shape.clip === 0 ? '' : `<g clip-path="url(#c${shape.clip})">`}`;
          open = shape.clip;
        }
        const element = shape.markup(shape.fill, shape.stroke, isInked);
        body +=
          shape.rule === undefined || shape.rule === '' ? element : element.replace('/>', `${shape.rule}/>`);
      }
      body += open === 0 ? '' : '</g>';
      // The words are the chart's to show and a reader's to select. A screen reader reads the chart by
      // its name and its marks, so the words in it are hidden from one. A word R set at the chart's
      // edge, its descender a point past it, draws into the frame's padding rather than being cut.
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${write(width)}pt" height="${write(height)}pt" viewBox="0 0 ${write(width)} ${write(height)}" font-family="${stacks.sans}" style="white-space:pre;overflow:visible">${defs}<g aria-hidden="true">${body}</g></svg>`;
    }

    return {ctx, take};
  }

  function writeGeometry(segments: readonly Segment[]): string {
    const [first] = segments;
    if (segments.length === 1 && first?.kind === 'rect') {
      return `<rect x="${write(first.x)}" y="${write(first.y)}" width="${write(first.w)}" height="${write(first.h)}"/>`;
    }
    if (segments.length === 1 && first?.kind === 'circle') {
      return `<circle cx="${write(first.x)}" cy="${write(first.y)}" r="${write(first.r)}"/>`;
    }
    const data = segments
      .map(segment => {
        if (segment.kind === 'close') {
          return 'Z';
        }
        if (segment.kind === 'rect') {
          return `M${write(segment.x)} ${write(segment.y)}h${write(segment.w)}v${write(segment.h)}h${write(-segment.w)}Z`;
        }
        if (segment.kind === 'circle') {
          const {x, y, r} = segment;
          return `M${write(x - r)} ${write(y)}a${write(r)} ${write(r)} 0 1 0 ${write(2 * r)} 0a${write(r)} ${write(r)} 0 1 0 ${write(-2 * r)} 0`;
        }
        return `${segment.kind === 'move' ? 'M' : 'L'}${write(segment.x)} ${write(segment.y)}`;
      })
      .join('');
    return `<path d="${data}"/>`;
  }

  function writePaint(kind: 'fill' | 'stroke', paint: Paint | undefined, isInked: boolean): string {
    if (paint === undefined) {
      return '';
    }
    const {color, alpha} = readColor(paint.color, isInked);
    const painted = ` ${kind}="${color}"${writeAttribute(`${kind}-opacity`, alpha, OPAQUE)}`;
    return kind === 'fill' ? painted : `${painted}${writeStrokeLook(paint)}`;
  }

  /** A canvas color as SVG's, its black the page's ink when `isInked`, with its alpha apart. */
  function readColor(css: string, isInked: boolean): {readonly color: string; readonly alpha: string} {
    const channels = COLOR_PATTERN.exec(css)?.slice(1).map(Number) ?? [0, 0, 0, 1];
    const [red = 0, green = 0, blue = 0, alpha = 1] = channels;
    const rgb = [red, green, blue];
    const isBlack = rgb.every(channel => channel === 0);
    const hex = `#${rgb.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
    return {color: isInked && isBlack ? 'currentColor' : hex, alpha: write(Math.min(alpha, 1))};
  }

  /** A stroke's width, dashes, caps and joins, each left out at SVG's own default. */
  function writeStrokeLook(paint: Paint): string {
    return [
      writeAttribute('stroke-width', paint.width === undefined ? undefined : write(paint.width), '1'),
      writeAttribute('stroke-dasharray', paint.dash, undefined),
      writeAttribute('stroke-linecap', paint.cap, 'butt'),
      writeAttribute('stroke-linejoin', paint.join, 'miter')
    ].join('');
  }

  /** An attribute, or nothing when it has no value or SVG's default one. */
  function writeAttribute(name: string, value: string | undefined, fallback: string | undefined): string {
    return value === undefined || value === fallback ? '' : ` ${name}="${value}"`;
  }

  /** A canvas font as CSS in the chart's stacks, and as SVG attributes. */
  function computeFont(font: string) {
    const [, face = '', size = String(DEFAULT_FONT_PX), family = 'sans-serif'] =
      FONT_PATTERN.exec(font) ?? [];
    const isBold = face.includes('bold');
    const isItalic = face.includes('italic');
    const stack = computeStack(family);
    const drawn = Number(size) * HALF;
    return {
      // At the size the SVG draws it, since a system font's spacing changes with its size.
      css: `${writeWhen(isItalic, 'italic ')}${writeWhen(isBold, 'bold ')}${drawn}px ${stack}`,
      size: drawn,
      weight: writeWhen(isBold, ' font-weight="bold"'),
      style: writeWhen(isItalic, ' font-style="italic"'),
      family: writeWhen(stack !== stacks.sans, ` font-family="${stack.replaceAll('"', "'")}"`)
    };
  }

  function computeStack(family: string): string {
    const kind = STACK_BY_FAMILY.get(family);
    return kind === undefined ? `'${family.replaceAll("'", '')}', ${stacks.sans}` : stacks[kind];
  }

  function writeWhen(isShown: boolean, text: string): string {
    return isShown ? text : '';
  }

  function write(value: number): string {
    const rounded = Math.round(value * 100) / 100;
    return Object.is(rounded, -0) ? '0' : String(rounded);
  }

  /** RGBA pixels as a PNG, stored without compression, which a chart's few rasters afford. */
  function encodePng(pixels: Uint8ClampedArray, width: number, height: number): string {
    const rowLength = width * 4 + 1;
    const raw = new Uint8Array(rowLength * height);
    for (let row = 0; row < height; row += 1) {
      raw.set(pixels.subarray(row * width * 4, (row + 1) * width * 4), row * rowLength + 1);
    }
    const blockSize = 65535;
    const blocks = Math.max(1, Math.ceil(raw.length / blockSize));
    const zlib = new Uint8Array(2 + raw.length + blocks * 5 + 4);
    zlib.set([0x78, 0x01]);
    let offset = 2;
    for (let block = 0; block < blocks; block += 1) {
      const chunk = raw.subarray(block * blockSize, (block + 1) * blockSize);
      zlib.set(
        [
          block === blocks - 1 ? 1 : 0,
          chunk.length & 0xff,
          chunk.length >> 8,
          ~chunk.length & 0xff,
          (~chunk.length >> 8) & 0xff
        ],
        offset
      );
      zlib.set(chunk, offset + 5);
      offset += 5 + chunk.length;
    }
    let low = 1;
    let high = 0;
    for (const byte of raw) {
      low = (low + byte) % 65521;
      high = (high + low) % 65521;
    }
    new DataView(zlib.buffer).setUint32(offset, ((high << 16) | low) >>> 0);
    const header = new Uint8Array(13);
    new DataView(header.buffer).setUint32(0, width);
    new DataView(header.buffer).setUint32(4, height);
    header.set([8, 6, 0, 0, 0], 8);
    const parts = [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunkOf('IHDR', header),
      chunkOf('IDAT', zlib),
      chunkOf('IEND', new Uint8Array())
    ];
    let binary = '';
    for (const part of parts) {
      for (const byte of part) {
        binary += String.fromCharCode(byte);
      }
    }
    return btoa(binary);
  }

  function chunkOf(type: string, data: Uint8Array): Uint8Array {
    const chunk = new Uint8Array(12 + data.length);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, data.length);
    for (let index = 0; index < 4; index += 1) {
      chunk[4 + index] = type.charCodeAt(index);
    }
    chunk.set(data, 8);
    let crc = 0xffffffff;
    for (const byte of chunk.subarray(4, 8 + data.length)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) {
        crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
      }
    }
    view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
    return chunk;
  }
}
