/*
 * What a view cell draws with: a canvas, the element's size, and page text under it: a legend, a readout
 * and a caption. An author draws in the shell's units and names colors. The backing store, pixel ratio
 * and resolved colors stay the runtime's.
 */

import {describeMissingHtmlView} from '@typerionlabs/format/cells';

import {computed, signal} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import {formatTextValue} from '#/sandbox/textFormatting.ts';
import {computeInkProperty} from '#/sandbox/views.ts';
import type {MountedView} from '#/sandbox/views.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {MAX_CELL_TEXT_LENGTH, MAX_LEGEND_ENTRIES} from '#/schemas/messages.ts';
import type {FrameTheme, LegendEntry} from '#/schemas/messages.ts';
import {checkIsInkName, INK_NAMES} from '#/theme.ts';
import type {InkName} from '#/theme.ts';

/*
 * Types.
 */

export type ViewBinding = MountedView & {readonly theme: Signal<FrameTheme>};

export type ViewSize = {readonly width: number; readonly height: number};

export type Scene = {
  readonly context: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
  readonly ink: string;
  readonly paper: string;
  readonly color: (name: InkName) => string;
};

export type Canvas = {
  readonly width: number;
  readonly height: number;
  readonly locate: (pointer: {readonly clientX: number; readonly clientY: number}) => {
    readonly x: number;
    readonly y: number;
  };
};

export type ViewApi = {
  readonly canvas: (draw: (scene: Scene) => void) => Canvas;
  readonly legend: (entries: readonly LegendEntry[]) => void;
  readonly caption: (text: unknown) => void;
  readonly readout: (text: unknown) => void;
  readonly size: Signal<ViewSize & {readonly pixelRatio: number}>;
};

/**
 * What a view hands the host as page text under its frame, so the frame's height follows the picture's
 * shape alone.
 */
export type ViewPageText = {
  readonly onLegend: (entries: readonly LegendEntry[]) => void;
  readonly onCaption: (text: string) => void;
  readonly onReadout: (text: string) => void;
};

export type ViewScope = {
  readonly effect: (run: () => void | (() => void)) => () => void;
  readonly addDisposer: (dispose: () => void) => void;
};

export type Fit = {readonly cssWidth: number; readonly pixelRatio: number};

/*
 * Constants.
 */

/** Three device pixels keep phone drawings sharp. The area cap bounds software-canvas work. */
const PIXEL_RATIO_CAP = 3;
const MAX_BACKING_PIXELS = 4_000_000;

/**
 * Each canvas's drawing units, read from the shell's `width` and `height` before its backing store is
 * first resized, since that resize writes those same attributes.
 */
const drawingByCanvas = new WeakMap<HTMLCanvasElement, ViewSize>();

export function createViewApi(
  binding: ViewBinding | undefined,
  scope: ViewScope,
  pageText: ViewPageText
): ViewApi {
  const state: {disposeCanvas: (() => void) | undefined; postedLegend: string | undefined} = {
    disposeCanvas: undefined,
    postedLegend: undefined
  };
  return {
    size:
      binding === undefined
        ? computed(() => {
            throw new Error(describeMissingHtmlView('size'));
          })
        : watchSize(binding, scope),
    canvas: draw => {
      const bound = requireBinding(binding, 'canvas');
      const element = requireCanvasElement(bound);
      // A view has one drawing, so a later call replaces the earlier.
      state.disposeCanvas?.();
      const dispose = drawCanvas(bound, element, scope, draw);
      state.disposeCanvas = dispose;
      scope.addDisposer(dispose);
      return describeCanvas(element, readDrawing(element));
    },
    legend: entries => {
      requireBinding(binding, 'legend');
      const checked = checkLegend(entries);
      const key = JSON.stringify(checked);
      if (key === state.postedLegend) {
        return;
      }
      state.postedLegend = key;
      pageText.onLegend(checked);
    },
    caption: createTextSlot(binding, scope, 'caption', pageText.onCaption),
    readout: createTextSlot(binding, scope, 'readout', pageText.onReadout)
  };
}

/*
 * Helpers.
 */

/** Before layout, with no width to go by, this is the drawing's own size. */
export function computeBackingSize(drawing: ViewSize, fit: Fit): ViewSize {
  const cssWidth = fit.cssWidth === 0 ? drawing.width : fit.cssWidth;
  const cssHeight = (cssWidth * drawing.height) / drawing.width;
  const pixelRatio = computePixelRatio({width: cssWidth, height: cssHeight}, fit.pixelRatio);
  const scale = fit.cssWidth === 0 ? 1 : (cssWidth * pixelRatio) / drawing.width;
  return {
    width: Math.max(1, Math.round(drawing.width * scale)),
    height: Math.max(1, Math.round(drawing.height * scale))
  };
}

/**
 * @sideEffect Sizes the canvas and starts the drawing's effect. Returns its stop.
 */
function drawCanvas(
  binding: ViewBinding,
  element: HTMLCanvasElement,
  scope: ViewScope,
  draw: (scene: Scene) => void
): () => void {
  const drawing = readDrawing(element);
  // The backing store's whole device pixels would nudge the shown height by a fraction at each width.
  element.style.aspectRatio = `${drawing.width} / ${drawing.height}`;
  const context = createContext(element);
  const colors = createColorReader(binding, element);
  const fit = watchFit(binding, element, scope);
  return scope.effect(() => {
    fitBackingStore(element, computeBackingSize(drawing, fit.get()));
    colors.follow(binding.theme.get());
    // A context keeps its settings between drawings, so each starts from the defaults.
    context.save();
    try {
      context.setTransform(element.width / drawing.width, 0, 0, element.height / drawing.height, 0, 0);
      context.clearRect(0, 0, drawing.width, drawing.height);
      draw({
        context,
        ...drawing,
        ink: colors.readInk(),
        paper: colors.read('var(--paper)'),
        color: name => colors.read(`var(${computeInkProperty(requireInkName(name))})`)
      });
    } finally {
      context.restore();
    }
  });
}

/**
 * The shell's `width` and `height` are the drawing's units, so an author's constants mean the same on
 * every screen.
 * @sideEffect Writes `drawingByCanvas` on a canvas's first read.
 */
function readDrawing(element: HTMLCanvasElement): ViewSize {
  const known = drawingByCanvas.get(element);
  if (known !== undefined) {
    return known;
  }
  const drawing = {width: element.width, height: element.height};
  drawingByCanvas.set(element, drawing);
  return drawing;
}

function describeCanvas(element: HTMLCanvasElement, drawing: ViewSize): Canvas {
  const {width, height} = drawing;
  return {
    width,
    height,
    locate: pointer => {
      const box = element.getBoundingClientRect();
      return {
        x: ((pointer.clientX - box.left) / box.width) * width,
        y: ((pointer.clientY - box.top) / box.height) * height
      };
    }
  };
}

/** @throws In the author's words, for a legend the host would refuse. */
function checkLegend(entries: unknown): readonly LegendEntry[] {
  if (!Array.isArray(entries)) {
    throw new TypeError('legend() takes a list of entries, each with an ink and a label.');
  }
  if (entries.length > MAX_LEGEND_ENTRIES) {
    throw new RangeError(
      `A legend holds at most ${MAX_LEGEND_ENTRIES} entries, and this one has ${entries.length}.`
    );
  }
  return entries.map((entry: unknown, index) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new TypeError(
        `A legend's entry ${index} is an object with an ink and a label, such as {ink: 'blue', label: 'Rain'}.`
      );
    }
    const {ink, label} = entry as {readonly ink?: unknown; readonly label?: unknown};
    if (typeof label !== 'string') {
      throw new TypeError(`A legend's entry ${index} needs a label as text.`);
    }
    if (label.length > MAX_TEXT_LENGTH) {
      throw new RangeError(`A legend's label holds at most ${MAX_TEXT_LENGTH} characters.`);
    }
    return {ink: requireInkName(ink), label};
  });
}

/**
 * A line of page text a later call replaces, read again as each signal it reads changes, and handed on
 * only when its words do.
 */
function createTextSlot(
  binding: ViewBinding | undefined,
  scope: ViewScope,
  caller: 'caption' | 'readout',
  post: (text: string) => void
): (text: unknown) => void {
  const state: {stop: (() => void) | undefined; posted: string | undefined} = {
    stop: undefined,
    posted: undefined
  };
  return text => {
    requireBinding(binding, caller);
    state.stop?.();
    state.stop = scope.effect(() => {
      const words = formatTextValue(text);
      if (words.length > MAX_CELL_TEXT_LENGTH) {
        throw new RangeError(`A ${caller} holds at most ${MAX_CELL_TEXT_LENGTH} characters.`);
      }
      if (words === state.posted) {
        return;
      }
      state.posted = words;
      post(words);
    });
  };
}

function requireBinding(binding: ViewBinding | undefined, caller: string): ViewBinding {
  if (binding === undefined) {
    throw new Error(describeMissingHtmlView(caller));
  }
  return binding;
}

function requireCanvasElement(binding: ViewBinding): HTMLCanvasElement {
  const {element, window} = binding;
  if (!(element instanceof window.HTMLCanvasElement)) {
    throw new TypeError(
      `The HTML view is <${element.tagName.toLowerCase()}>, but canvas() needs a <canvas>. In the HTML tab, use <canvas data-view width="…" height="…">.`
    );
  }
  return element;
}

function requireInkName(name: unknown): InkName {
  if (!checkIsInkName(name)) {
    throw new Error(`"${String(name)}" isn't an ink. The inks are ${INK_NAMES.join(', ')}.`);
  }
  return name;
}

/**
 * `willReadFrequently` asks for a software canvas. On Firefox for Android the accelerated canvas
 * intermittently leaked one shape's rotation into another, as if a `restore` had been dropped.
 */
function createContext(element: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = element.getContext('2d', {willReadFrequently: true});
  if (context === null) {
    throw new Error('The canvas has no 2D context.');
  }
  return context;
}

/**
 * The first reading may be zero, before layout, and the observer's first report corrects it.
 * @sideEffect Observes the canvas until the run ends.
 */
function watchFit(binding: ViewBinding, element: HTMLCanvasElement, scope: ViewScope): Signal<Fit> {
  const readFit = (): Fit => ({
    cssWidth: element.getBoundingClientRect().width,
    pixelRatio: binding.window.devicePixelRatio
  });
  const fit = signal(readFit(), {
    equals: (a, b) => a.cssWidth === b.cssWidth && a.pixelRatio === b.pixelRatio
  });
  const observer = new binding.window.ResizeObserver(() => fit.set(readFit()));
  observer.observe(element);
  scope.addDisposer(() => observer.disconnect());
  return fit;
}

/**
 * Lets a self-sizing renderer, such as a WebGL scene, follow the frame without its own observer.
 * @sideEffect Observes the element until the run ends.
 */
function watchSize(binding: ViewBinding, scope: ViewScope): Signal<ViewSize & {readonly pixelRatio: number}> {
  const readSize = (): ViewSize & {readonly pixelRatio: number} => {
    const box = binding.element.getBoundingClientRect();
    return {
      width: box.width,
      height: box.height,
      pixelRatio: computePixelRatio(box, binding.window.devicePixelRatio)
    };
  };
  const size = signal(readSize(), {
    equals: (a, b) => a.width === b.width && a.height === b.height && a.pixelRatio === b.pixelRatio
  });
  const observer = new binding.window.ResizeObserver(() => size.set(readSize()));
  observer.observe(binding.element);
  scope.addDisposer(() => observer.disconnect());
  return size;
}

function computePixelRatio(size: ViewSize, devicePixelRatio: number): number {
  const area = Math.max(1, size.width * size.height);
  return Math.min(devicePixelRatio, PIXEL_RATIO_CAP, Math.sqrt(MAX_BACKING_PIXELS / area));
}

/** @sideEffect Resizing the store clears it and resets the context, which the caller sets up again. */
function fitBackingStore(element: HTMLCanvasElement, backing: ViewSize): void {
  if (element.width !== backing.width) {
    element.width = backing.width;
  }
  if (element.height !== backing.height) {
    element.height = backing.height;
  }
}

/**
 * Reads colors off a probe's `color` in the view's own window. The runtime's `getComputedStyle` returns
 * empty values for another document's element in Firefox, and a custom property's computed value is the
 * unresolved `light-dark()` text. The probe opts out of forced colors, which would repaint every read as
 * the text color.
 * @sideEffect Adds the probe to the view's body.
 */
function createColorReader(binding: ViewBinding, element: HTMLCanvasElement) {
  const probe = binding.document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText =
    'position: absolute; width: 0; height: 0; overflow: hidden; pointer-events: none; forced-color-adjust: none;';
  binding.document.body.append(probe);
  const resolved = new Map<string, string>();
  const followed: {theme: FrameTheme | undefined} = {theme: undefined};
  const readOnce = (key: string, read: () => string): string => {
    const known = resolved.get(key);
    if (known !== undefined) {
      return known;
    }
    const color = read();
    resolved.set(key, color);
    return color;
  };
  return {
    follow: (theme: FrameTheme): void => {
      if (theme !== followed.theme) {
        followed.theme = theme;
        resolved.clear();
      }
    },
    read: (css: string): string =>
      readOnce(css, () => {
        probe.style.color = css;
        return binding.window.getComputedStyle(probe).color;
      }),
    /** The canvas inherits its text color, so an author's CSS on the body reaches it. */
    readInk: (): string => readOnce('ink', () => binding.window.getComputedStyle(element).color)
  };
}
