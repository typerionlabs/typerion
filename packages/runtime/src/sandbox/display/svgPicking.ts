/*
 * Picking along the axes of a chart drawn as SVG, as an Observable Plot figure is. The frame has no
 * scales of its own for an SVG, so the code that drew it sends a map of where its plot lies in the SVG's
 * own units and how each axis maps to them, and a pick is drawn and read through the SVG's scaling as
 * the page lays it out.
 */

import {
  attachPicking,
  checkBoxesOverlap,
  checkIsClick,
  createCategoryPainter,
  findLegendEntry
} from '#/sandbox/display/chartPicking.ts';
import type {AxisMap, ChartPicking, PickPanel, PickSurface, StepAt} from '#/sandbox/display/chartPicking.ts';
import type {ChartCategory, ChartPickPart, DisplayPick} from '#/schemas/chartPicks.ts';
import type {SvgAxisMap, SvgPickMap} from '#/schemas/displays.ts';

/*
 * Types.
 */

type SvgLegend = NonNullable<SvgPickMap['legend']>;

/*
 * Constants.
 */

/** Legend keys may reach three text lines left or high, as native tall swatches do. */
const SWATCH_ROW_LINES = 3;

/** Small keys are at most this many text lines high, and twice as wide. */
const SWATCH_LINES = 1.6;

const SWATCH_STEPS = [0.6, 1.2, 1.8, 2.4] as const;
const FILLED_SHAPES = 'svg path, svg rect, svg polygon, svg circle, svg ellipse, svg use';
const LEGEND_SHAPES = `${FILLED_SHAPES}, svg line, svg polyline`;
const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const RGB_COLOR = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/;

/*
 * Helpers.
 */

/**
 * Picking along an SVG chart's shared-axis panels and drawn legend through `map`, in the SVG's own units.
 * @sideEffect Adds a layer, a stylesheet and listeners until the returned controller is disposed.
 */
export function attachSvgPicking(
  root: HTMLElement,
  map: SvgPickMap,
  pick: DisplayPick | Omit<DisplayPick, 'bindingId'>,
  onPick: (pick: readonly ChartPickPart[]) => void,
  readStepped: () => StepAt | undefined
): ChartPicking {
  const panels = [map.box];
  if (map.panels !== undefined) {
    for (const panel of map.panels) {
      panels.push(panel);
    }
  }
  const legend = computeSvgLegend(root, map.legend);
  const surface: PickSurface = {
    panels: () => panels.map(panel => readPanel(root, map, panel)),
    legend
  };
  const picking = attachPicking(root, surface, pick, onPick, readStepped);
  return {
    show: picking.show,
    dispose: () => {
      picking.dispose();
      legend.restore();
    }
  };
}

/**
 * An SVG chart's axis as picking sees it, through `toLocal`, which takes the SVG's units to the plot's
 * pixels.
 */
export function computeSvgAxisMap(axis: SvgAxisMap, toLocal: (at: number) => number): AxisMap {
  if (axis.kind === 'bands') {
    return {
      kind: 'bands',
      bands: axis.bands.map(band => {
        const [start, end] = [toLocal(band.start), toLocal(band.end)].toSorted((one, other) => one - other);
        return {category: band.category, start: start ?? 0, end: end ?? 0};
      })
    };
  }
  const warp = axis.scale === 'log' ? Math.log10 : (value: number): number => value;
  const unwarp =
    axis.scale === 'log' ? (value: number): number => 10 ** value : (value: number): number => value;
  const from = warp(axis.domain[0]);
  const to = warp(axis.domain[1]);
  const start = toLocal(axis.range[0]);
  const end = toLocal(axis.range[1]);
  return {
    kind: 'continuous',
    toPixel: value => start + ((warp(value) - from) / (to - from)) * (end - start),
    fromPixel: at => unwarp(from + ((at - start) / (end - start)) * (to - from)),
    bins: axis.bins
  };
}

/** A text-only legend can pick labels without guessing a series from its paint. */
function computeSvgLegend(
  root: HTMLElement,
  legend: SvgLegend | undefined
): PickSurface['legend'] & {restore: () => void} {
  if (legend === undefined) {
    const empty: readonly never[] = [];
    return {
      categories: () => empty,
      entries: () => empty,
      paint: () => undefined,
      restore: () => undefined,
      listen: () => undefined,
      drag: undefined
    };
  }
  const fills = legend.colors.map(computeRgb);
  const series = computeSvgSeries(legend.categories, fills);
  const entries = (): readonly (readonly Element[])[] => findSvgLegendEntries(root, legend.categories, fills);
  const drag = computeSvgSeriesDrag(root, legend, entries, series);
  return {
    categories: () => legend.categories,
    entries,
    drag,
    ...computeSvgPaint(root, legend.categories, entries(), series),
    listen: (onClick, signal) => {
      const press = {x: 0, y: 0};
      root.addEventListener(
        'pointerdown',
        event => {
          press.x = event.clientX;
          press.y = event.clientY;
        },
        {capture: true, signal}
      );
      root.addEventListener(
        'click',
        event => {
          if (!checkIsClick(event.clientX - press.x, event.clientY - press.y)) {
            return;
          }
          const drawn = entries();
          const index = findLegendEntry(drawn, event.clientX, event.clientY);
          let category: ChartCategory | undefined;
          if (index !== undefined) {
            category = legend.categories[index];
          } else if (series.size !== 0) {
            category = findFilledCategories(
              root,
              drawn,
              legend.categories,
              series,
              new DOMRect(event.clientX, event.clientY, 0, 0),
              'under'
            )[0];
          }
          if (category !== undefined) {
            const markMode = event.shiftKey ? 'add' : 'replace';
            const mode = index === undefined ? markMode : 'toggle';
            onClick(category, mode);
          }
        },
        {signal}
      );
    }
  };
}

function computeSvgSeries(
  categories: readonly ChartCategory[],
  fills: readonly (string | undefined)[]
): ReadonlyMap<string, ChartCategory> {
  const series = new Map<string, ChartCategory>();
  for (let index = 0; index < fills.length; index += 1) {
    const fill = fills[index];
    const category = categories[index];
    if (fill !== undefined && category !== undefined && !series.has(fill)) {
      series.set(fill, category);
    }
  }
  return series;
}

/** @sideEffect Maps rendered marks and legend labels to their recorded categories. */
function computeSvgPaint(
  root: HTMLElement,
  categories: readonly ChartCategory[],
  entries: readonly (readonly Element[])[],
  series: ReadonlyMap<string, ChartCategory>
) {
  const painted = new Map<SVGElement, ChartCategory>();
  for (const shape of root.querySelectorAll<SVGElement>(LEGEND_SHAPES)) {
    const category = readSvgCategory(shape, series);
    if (category !== undefined) {
      painted.set(shape, category);
    }
  }
  for (const [index, elements] of entries.entries()) {
    const category = categories[index];
    if (category !== undefined) {
      for (const element of elements) {
        painted.set(element as SVGElement, category);
      }
    }
  }
  return createCategoryPainter(painted);
}

/** @sideEffect Reads a rendered mark's category, excluding reusable definitions. */
function readSvgCategory(
  shape: SVGElement,
  series: ReadonlyMap<string, ChartCategory>
): ChartCategory | undefined {
  if (shape.closest('defs, clipPath, mask, pattern, symbol') !== null) {
    return undefined;
  }
  const style = getComputedStyle(shape);
  return series.get(computeRgb(style.fill) ?? '') ?? series.get(computeRgb(style.stroke) ?? '');
}

function computeSvgSeriesDrag(
  root: HTMLElement,
  legend: SvgLegend,
  entries: () => readonly (readonly Element[])[],
  series: ReadonlyMap<string, ChartCategory>
): PickSurface['legend']['drag'] {
  if (series.size === 0) {
    return undefined;
  }
  return {
    extent: () => legend.extent,
    crossed: box => findFilledCategories(root, entries(), legend.categories, series, box, 'crossed')
  };
}

/** @sideEffect Reads the SVG's actual legend text, paint and geometry. */
function findSvgLegendEntries(
  root: HTMLElement,
  categories: readonly ChartCategory[],
  fills: readonly (string | undefined)[]
): readonly (readonly Element[])[] {
  const texts = new Map<string, Element>();
  for (const text of root.querySelectorAll('svg text')) {
    if (text.textContent !== null) {
      texts.set(text.textContent.trim(), text);
    }
  }
  const shapes = root.querySelectorAll(LEGEND_SHAPES);
  return categories.map((category, index) => {
    const text = texts.get(String(category));
    if (text === undefined) {
      return [];
    }
    const box = text.getBoundingClientRect();
    const swatches = findSvgSwatches(root, text, box, fills[index], shapes);
    return [text, ...swatches];
  });
}

/** @sideEffect Reads hit-tested keys and same-row painted keys from the SVG. */
function findSvgSwatches(
  root: HTMLElement,
  text: Element,
  box: DOMRect,
  fill: string | undefined,
  shapes: NodeListOf<Element>
): ReadonlySet<Element> {
  const found = new Set<Element>();
  const middle = box.top + box.height / 2;
  for (const step of SWATCH_STEPS) {
    for (const element of document.elementsFromPoint(box.left - box.height * step, middle)) {
      if (checkIsSmallSwatch(root, text, element, box.height)) {
        found.add(element);
      }
    }
  }
  if (fill !== undefined) {
    for (const shape of shapes) {
      if (checkIsColoredSwatch(shape, box, fill)) {
        found.add(shape);
      }
    }
  }
  return found;
}

/** @sideEffect Reads a hit-tested key's geometry. */
function checkIsSmallSwatch(root: HTMLElement, text: Element, element: Element, lineHeight: number): boolean {
  if (element === text || !root.contains(element) || element.tagName.toLowerCase() === 'svg') {
    return false;
  }
  const box = element.getBoundingClientRect();
  return box.height <= lineHeight * SWATCH_LINES && box.width <= lineHeight * SWATCH_LINES * 2;
}

/** @sideEffect Reads a same-row key's geometry and paint. */
function checkIsColoredSwatch(shape: Element, text: DOMRect, color: string): boolean {
  const box = shape.getBoundingClientRect();
  const middle = text.top + text.height / 2;
  if (
    box.height > text.height * SWATCH_ROW_LINES ||
    box.right > text.left ||
    box.left < text.left - text.height * SWATCH_ROW_LINES ||
    box.top > middle ||
    box.bottom < middle
  ) {
    return false;
  }
  const style = getComputedStyle(shape);
  return computeRgb(style.fill) === color || computeRgb(style.stroke) === color;
}

/** @sideEffect Reads filled SVG marks intersecting a gesture, excluding the legend's keys. */
function findFilledCategories(
  root: HTMLElement,
  entries: readonly (readonly Element[])[],
  categories: readonly ChartCategory[],
  series: ReadonlyMap<string, ChartCategory>,
  box: DOMRect,
  reach: 'crossed' | 'under'
): readonly ChartCategory[] {
  const swatches = new Set<Element>();
  for (const entry of entries) {
    for (const element of entry) {
      swatches.add(element);
    }
  }
  let shapes: Iterable<Element> = root.querySelectorAll(FILLED_SHAPES);
  if (reach === 'under') {
    shapes = document.elementsFromPoint(box.x, box.y);
  }
  const found = new Set<ChartCategory>();
  for (const shape of shapes) {
    const category = readFilledCategory(root, shape, swatches, series, box);
    if (category !== undefined) {
      found.add(category);
    }
  }
  return categories.filter(category => found.has(category));
}

/** @sideEffect Reads a shape's actual paint and intersection with the gesture. */
function readFilledCategory(
  root: HTMLElement,
  shape: Element,
  swatches: ReadonlySet<Element>,
  series: ReadonlyMap<string, ChartCategory>,
  box: DOMRect
): ChartCategory | undefined {
  if (!root.contains(shape) || swatches.has(shape)) {
    return undefined;
  }
  const fill = computeRgb(getComputedStyle(shape).fill);
  if (fill === undefined || !checkBoxesOverlap(shape.getBoundingClientRect(), box)) {
    return undefined;
  }
  return series.get(fill);
}

/** Normalizes the hex and RGB paint formats emitted by native SVG figures. */
function computeRgb(color: string): string | undefined {
  const text = color.trim();
  const hex = HEX_COLOR.exec(text);
  if (hex !== null) {
    return `${Number.parseInt(hex[1], 16)},${Number.parseInt(hex[2], 16)},${Number.parseInt(hex[3], 16)}`;
  }
  const rgb = RGB_COLOR.exec(text);
  if (rgb === null) {
    return undefined;
  }
  return `${rgb[1]},${rgb[2]},${rgb[3]}`;
}

/** The chart's plot on screen, read as each gesture starts, since the page can scale the SVG at any time. */
function readPanel(root: HTMLElement, map: SvgPickMap, panel: SvgPickMap['box']): PickPanel {
  const start = toScreen(root, panel.left, panel.top);
  const end = toScreen(root, panel.left + panel.width, panel.top + panel.height);
  const box = new DOMRect(start.x, start.y, end.x - start.x, end.y - start.y);
  return {
    box,
    axis: channel => {
      const axis = map[channel];
      if (axis === undefined) {
        return undefined;
      }
      // Each panel shares the first's axes, scaled from its own edge.
      const toLocal = (at: number): number => {
        if (channel === 'x') {
          return (
            toScreen(root, panel.left + ((at - map.box.left) / map.box.width) * panel.width, panel.top).x -
            box.left
          );
        }
        return (
          toScreen(root, panel.left, panel.top + ((at - map.box.top) / map.box.height) * panel.height).y -
          box.top
        );
      };
      return computeSvgAxisMap(axis, toLocal);
    }
  };
}

/** A point in the SVG's own units, on screen, through the SVG's scaling as the page lays it out. */
function toScreen(root: HTMLElement, x: number, y: number): DOMPoint {
  const matrix = root.querySelector('svg')?.getScreenCTM();
  if (matrix === null || matrix === undefined) {
    return new DOMPoint(x, y);
  }
  return new DOMPoint(x, y).matrixTransform(matrix);
}
