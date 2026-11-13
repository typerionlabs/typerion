/*
 * An Observable Plot figure as a chart's face: its SVG, and its marks for the hover details and "Show
 * data", read from what Plot drew. Plot keeps no marks on its figure, so each mark, a dot, bar, cell,
 * line point, region or waffle cell, is placed from its element and named by inverting the figure's
 * own scales, labelled as its axes are. A color legend's ramp stays, and its title names the colors.
 */

import {
  computeDecimalsByField,
  computeHoverName,
  computeTooltipLines,
  formatHoverNumber
} from '#/sandbox/display/chartHover.ts';
import {computeAxesName} from '#/sandbox/display/chartName.ts';
import type {ChartCategory, ChartPickAxis} from '#/schemas/chartPicks.ts';
import type {ChartMark, SvgAxisMap, SvgPickMap} from '#/schemas/displays.ts';
import {
  MAX_CHART_MARKS,
  MAX_MARK_LINES,
  MAX_MARKS_TEXT_LENGTH,
  MAX_PICK_BANDS,
  MAX_TEXT_LENGTH
} from '#/schemas/limits.ts';
import {CATEGORY_COLORS, SEQUENTIAL_COLORS} from '#/theme.ts';

/*
 * Types.
 */

/** What this file reads of a scale Plot exposes on its figure. */
export type PlotScale = {
  readonly type?: string;
  readonly domain?: readonly unknown[];
  readonly range?: readonly number[];
  readonly label?: string;
  readonly bandwidth?: number;
  readonly apply: (value: unknown) => number;
  readonly invert?: (at: number) => unknown;
};

/** A figure's color scale, which takes a value to a color. */
type PlotColorScale = {
  readonly domain?: readonly unknown[];
  readonly range?: readonly unknown[];
  readonly apply: (value: unknown) => string;
};

/** A Plot figure: its element, with its scales. */
export type PlotElement = Element & {readonly scale: (name: string) => PlotScale | undefined};

type Box = readonly [number, number, number, number];

/** A mark's place in the SVG, and its box when it covers an area, as two opposite corners. */
type Placed = {
  readonly x: number;
  readonly y: number;
  readonly box?: Box;
};

type ReadMark = Placed & {
  readonly title: string | undefined;
  readonly paint: string | undefined;
  readonly isRegion: boolean;
  readonly area?: number;
};

/** A mark as read, with the row it says and its title's own lines, if it has a title. */
type SaidMark = {
  readonly mark: ReadMark;
  readonly row: Readonly<Record<string, unknown>>;
  readonly titleLines: readonly string[] | undefined;
};

/** A Plot figure as a chart shows it: its SVG, its marks, and the row each mark says. */
export type PlotFigure = {
  readonly markup: string;
  /** Every mark, or none when they say more than a chart may carry, and `marksError` says why. */
  readonly marks: readonly ChartMark[] | undefined;
  readonly marksError: string | undefined;
  readonly rows: readonly Readonly<Record<string, unknown>>[];
};

/*
 * Constants.
 */

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Why a chart whose marks say more than `MAX_MARKS_TEXT_LENGTH` shows no details for any of them. */
const MARKS_TOO_LONG = "This chart's details can't be shown: its marks hold more than 2 MB of text.";

/** How a refusal of a band axis past `MAX_PICK_BANDS` names the axis. */
const AXIS_NAMES = {x: 'This x axis', y: 'This y axis'} as const;

const ELEMENT_NODE = 1;

/** The marks whose elements stand for data: Plot names each mark's group by its kind. */
const DATA_MARKS: ReadonlySet<string> = new Set(['dot', 'bar', 'rect', 'cell', 'line', 'waffle']);

/**
 * The marks that draw a region for each value, as a contour's bands and a density's rings: each says
 * its value by its color, at the middle of its outline, rather than places along the axes.
 */
const REGION_MARKS: ReadonlySet<string> = new Set(['contour', 'density', 'area']);

/** Plot's default color scheme for numbers, turbo, by its two ends, which the page's scale replaces. */
const PLOT_SCHEME_ENDS = ['rgb(35, 23, 27)', 'rgb(144, 12, 0)'] as const;

/** Plot's own default category colors, observable10, which the page's category colors replace. */
const PLOT_CATEGORIES: readonly string[] = [
  '#4269d0',
  '#efb118',
  '#ff725c',
  '#6cc5b0',
  '#3ca951',
  '#ff8ab7',
  '#a463f2',
  '#97bbf5',
  '#9c6b4e',
  '#9498a0'
];

/** How many stops draw a ramp's gradient in the page's sequential scale. */
const GRADIENT_STOPS = 16;

/** How finely a color scale is sampled to read a mark's color back as its value. */
const COLOR_SAMPLES = 1000;

/**
 * How far, as the sum of squared channel differences, a mark's color may lie from the nearest sample of
 * Plot's scheme and still be one Plot drew from it: about a unit a channel, past `rgb()`'s rounding. A
 * color farther off is the author's own, and keeps its paint.
 */
const SCHEME_MATCH_DISTANCE = 3;

/** A color's channels in Plot's own form, `rgb(35, 23, 27)`. */
const RGB_PATTERN = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/;

/** Plot's own default font, which the chart font replaces. */
const PLOT_FONT = 'system-ui, sans-serif';

/** A value is said to a hundredth of its axis's span, past the pixel a mark is placed to. */
const STEPS_PER_SPAN = 100;

/** A bar's ends are said to a tenth of its axis's span, past the inset Plot draws it with. */
const SPAN_STEPS = 10;

const DAY_MS = 86_400_000;

/** A day as every chart's details say it, Dec 31, 2025 in `en-US`, in the reader's locale. */
const DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC'
};

/** What a line cut to its cap ends with. */
const ELLIPSIS = '…';

/*
 * Helpers.
 */

/**
 * True for what `Plot.plot` returns: an element with the figure's scales. Known by its shape, since a
 * figure made in a view's document is another realm's `Element`.
 */
export function checkIsPlotFigure(value: unknown): value is PlotElement {
  return (
    typeof value === 'object' &&
    value !== null &&
    'outerHTML' in value &&
    typeof (value as {readonly scale?: unknown}).scale === 'function'
  );
}

/**
 * A Plot figure's SVG, in the chart font where Plot set its own, and its marks and their rows, by the
 * titles of its axes. Mark `i` says row `i`, so a pick of marks takes their rows.
 * @sideEffect Mutates `figure`: names it, repaints Plot's default colors and draws its ramps under it.
 * @throws When the figure holds no SVG plot.
 */
export function readPlotFigure(figure: PlotElement, chartFont: string): PlotFigure {
  const svg = findPlot(figure);
  if (svg === undefined) {
    throw new TypeError('This Plot figure has no plot to show.');
  }
  if (svg.getAttribute('font-family') === PLOT_FONT) {
    svg.setAttribute('font-family', chartFont);
  }
  const x = figure.scale('x');
  const y = figure.scale('y');
  const color = figure.scale('color') as PlotColorScale | undefined;
  const axisTitles = {x: readAxisTitle(x, svg, 'x'), y: readAxisTitle(y, svg, 'y')};
  // Named for a screen reader as every chart is: by Plot's ariaLabel, else its title, else its axes.
  const title = figure.querySelector(':scope > h2')?.textContent ?? undefined;
  svg.setAttribute('role', 'graphics-document');
  svg.setAttribute('aria-roledescription', 'visualization');
  svg.setAttribute(
    'aria-label',
    svg.getAttribute('aria-label') ?? title ?? computeAxesName(axisTitles.x, axisTitles.y)
  );
  const titles = {x: axisTitles.x ?? 'x', y: axisTitles.y ?? 'y'};
  const readColor = computeColorReader(color);
  const drawn = [...figure.querySelectorAll('svg')].filter(
    element => element !== svg && checkIsRamp(element)
  );
  // A figure that colors by a number has its ramp, as every chart has its legend, whether its author
  // asked Plot for one or not.
  const ramps = drawn.length > 0 ? drawn : readColorRamp(figure);
  // Plot keeps no label on its color scale, so a legend's title names it, else a plain word.
  const colorTitle = ramps.map(readRampTitle).find(rampTitle => rampTitle !== undefined) ?? 'Value';
  const groups = [...svg.querySelectorAll('g[aria-label]')];
  const placed = groups
    .flatMap(group => {
      const kind = group.getAttribute('aria-label') ?? '';
      if (!DATA_MARKS.has(kind) && !REGION_MARKS.has(kind)) {
        return [];
      }
      const shape = readMarkShape(kind);
      return [...group.children].flatMap(element => readMark(element, group, shape));
    })
    .slice(0, MAX_CHART_MARKS);
  // Each mark's place and what it says, before its numbers are written, since a field's decimals come
  // from every mark's value of it, as a Vega chart's do.
  const said = placed.flatMap(mark => sayMark(mark, {x, y}, titles, readColor, colorTitle));
  const rows = said.map(({row, titleLines}) => (titleLines === undefined ? writeDays(row) : row));
  const shown = computeShownMarks(said);
  if (checkIsPlotScheme(color)) {
    paintSequential(groups, color);
  }
  paintCategories(groups, color);
  paintLoneMarks(groups);
  appendRamps(svg, ramps, {isPlotScheme: checkIsPlotScheme(color), chartFont, left: readRange(x)[0]});
  return {markup: svg.outerHTML, marks: shown.marks, marksError: shown.marksError, rows};
}

/**
 * Every mark as the frame shows it, or none with the reason when their text passes a chart's total.
 * Marks are kept whole or not at all, so mark `i` always says row `i` and no reader meets a chart whose
 * later marks say nothing.
 */
function computeShownMarks(said: readonly SaidMark[]): {
  readonly marks: readonly ChartMark[] | undefined;
  readonly marksError: string | undefined;
} {
  // A number reads to the decimals its field's spread calls for, as every chart's hover does.
  const decimalsByField = computeDecimalsByField(said.map(({row}) => row));
  const marks = said.map(entry => computeChartMark(entry, decimalsByField));
  if (!checkIsWithinTextCap(marks)) {
    return {marks: undefined, marksError: MARKS_TOO_LONG};
  }
  return {marks, marksError: undefined};
}

/**
 * Where a Plot figure's plot lies and how its picked axes map to its SVG, read from the figure's own
 * scales, and each axis as a reader picks along it: a number's or a date's extent, or its categories.
 * @throws In the author's words, for an axis the figure lacks.
 */
export function readPlotPick(
  figure: PlotElement,
  channels: readonly ('x' | 'y')[]
): {readonly map: SvgPickMap; readonly axes: readonly ChartPickAxis[]} {
  const x = figure.scale('x');
  const y = figure.scale('y');
  const svg = findPlot(figure);
  if (svg === undefined) {
    throw new TypeError('This Plot figure has no plot to show.');
  }
  const [left, right] = readPlotRange(x, svg, 'x').toSorted((one, other) => one - other);
  const [top, bottom] = readPlotRange(y, svg, 'y').toSorted((one, other) => one - other);
  const box = {left, top, width: right - left, height: bottom - top};
  const scales = {x, y};
  const read = channels.map(channel => {
    const scale = scales[channel];
    if (scale === undefined) {
      throw new TypeError(`This Observable Plot chart has no ${channel} axis to pick along.`);
    }
    const title = readAxisTitle(scale, svg, channel) ?? channel;
    return {channel, ...readScaleAxis(scale, channel, title)};
  });
  return {
    map: {box, ...Object.fromEntries(read.map(({channel, map}) => [channel, map]))},
    axes: read.map(({axis}) => axis)
  };
}

/** The figure's plot: the figure itself when it is an SVG, else the last SVG it holds, past its legends. */
function findPlot(figure: PlotElement): Element | undefined {
  if (checkIsSvg(figure)) {
    return figure;
  }
  return [...figure.querySelectorAll('svg')].at(-1);
}

function checkIsSvg(element: Element): boolean {
  return element.namespaceURI === SVG_NAMESPACE && element.localName === 'svg';
}

function checkIsRamp(element: Element): boolean {
  return /-ramp\b/.test(element.getAttribute('class') ?? '');
}

function readMarkShape(kind: string): 'region' | 'waffle' | 'element' {
  if (REGION_MARKS.has(kind)) {
    return 'region';
  }
  return kind === 'waffle' ? 'waffle' : 'element';
}

/**
 * What a mark says, as a row, or nothing for a titled mark whose title says nothing. Plot's own title
 * for a mark says it, as its author wrote it, and a region says only its value.
 */
function sayMark(
  mark: ReadMark,
  scales: {readonly x: PlotScale | undefined; readonly y: PlotScale | undefined},
  titles: {readonly x: string; readonly y: string},
  readColor: (paint: string) => unknown,
  colorTitle: string
): readonly SaidMark[] {
  const colorValue = mark.paint === undefined ? undefined : readColor(mark.paint);
  const colorRow: Readonly<Record<string, unknown>> =
    colorValue === undefined ? {} : {[colorTitle]: colorValue};
  if (mark.title !== undefined) {
    const lines = mark.title.split('\n').filter(line => line.trim() !== '');
    const row = Object.fromEntries(lines.map(line => splitTitleLine(line)));
    return Object.keys(row).length === 0 ? [] : [{mark, row, titleLines: lines}];
  }
  if (mark.isRegion) {
    return Object.keys(colorRow).length === 0 ? [] : [{mark, row: colorRow, titleLines: undefined}];
  }
  const values = {x: readMarkX(mark, scales.x), y: readMarkY(mark, scales.y)};
  const row = {
    ...Object.fromEntries(
      (['x', 'y'] as const).flatMap(channel =>
        values[channel] === undefined ? [] : [[titles[channel], values[channel]]]
      )
    ),
    ...colorRow
  };
  return [{mark, row, titleLines: undefined}];
}

/** A bar across a number axis covers a span, as a histogram's bin does, which it says as Vega does. */
function readMarkX(mark: ReadMark, x: PlotScale | undefined): unknown {
  if (mark.box !== undefined && x?.invert !== undefined) {
    return readSpan(x, mark.box[0], mark.box[2]);
  }
  return readValue(x, mark.x);
}

/** A waffle's squares cover the area its bar would, so its value is the bar's of the same width. */
function readMarkY(mark: ReadMark, y: PlotScale | undefined): unknown {
  if (mark.area !== undefined && mark.box !== undefined && y !== undefined) {
    return readValue(y, y.apply(0) - mark.area / (mark.box[2] - mark.box[0]));
  }
  return readValue(y, mark.y);
}

/** A day crosses to the table as its ISO day, as a data cell's does. */
function writeDays(row: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(row).map(([title, value]) => [title, value instanceof Date ? writeDay(value) : value])
  );
}

/** A mark as the frame shows it: its place, its box, and its lines. A day reads as a Vega chart's does. */
function computeChartMark(
  {mark, row, titleLines}: SaidMark,
  decimalsByField: ReadonlyMap<string, number>
): ChartMark {
  const lines = titleLines ?? computeRowLines(row, decimalsByField);
  const fitted = lines.slice(0, MAX_MARK_LINES).map(line => fitLine(line));
  if (mark.box === undefined) {
    return {x: mark.x, y: mark.y, lines: fitted};
  }
  return {x: mark.x, y: mark.y, lines: fitted, box: mark.box};
}

function computeRowLines(
  row: Readonly<Record<string, unknown>>,
  decimalsByField: ReadonlyMap<string, number>
): readonly string[] {
  const said = Object.fromEntries(
    Object.entries(row).map(([title, value]) => [title, value instanceof Date ? sayValue(value) : value])
  );
  return computeTooltipLines(said, decimalsByField) ?? [];
}

/** A line within a mark's cap, cut with an ellipsis past it. */
function fitLine(line: string): string {
  if (line.length <= MAX_TEXT_LENGTH) {
    return line;
  }
  return `${line.slice(0, MAX_TEXT_LENGTH - ELLIPSIS.length)}${ELLIPSIS}`;
}

/** Whether the marks' lines fit the text a chart's marks may say in all. */
function checkIsWithinTextCap(marks: readonly ChartMark[]): boolean {
  const total = marks.reduce(
    (sum, mark) => sum + mark.lines.reduce((lines, line) => lines + line.length, 0),
    0
  );
  return total <= MAX_MARKS_TEXT_LENGTH;
}

/** The ramp legend Plot draws for a figure's color scale on request, or none for one with categories. */
function readColorRamp(figure: PlotElement): readonly Element[] {
  const legend = (figure as {readonly legend?: (name: string) => unknown}).legend?.('color');
  if (!checkIsElement(legend)) {
    return [];
  }
  return checkIsRamp(legend) ? [legend] : [];
}

/** Known by its node type, since Plot draws a legend in the figure's own realm. */
function checkIsElement(value: unknown): value is Element {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as {readonly nodeType?: unknown}).nodeType === ELEMENT_NODE
  );
}

/** A ramp legend's title, the text outside its ticks, or `undefined` for one without. */
function readRampTitle(ramp: Element): string | undefined {
  const title = [...ramp.querySelectorAll('text')].find(text => text.closest('.tick') === null);
  const words = title?.textContent?.trim();
  return words === undefined || words === '' ? undefined : words;
}

/**
 * @sideEffect Draws each of the figure's ramp legends under its plot, in the same SVG, so the page
 * shows it as Plot does and every mark keeps its place. A ramp in Plot's default scheme is drawn in the
 * page's sequential scale, as its marks are.
 */
function appendRamps(
  svg: Element,
  ramps: readonly Element[],
  look: {readonly isPlotScheme: boolean; readonly chartFont: string; readonly left: number}
): void {
  if (ramps.length === 0) {
    return;
  }
  const viewBox = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const plotHeight = Number(svg.getAttribute('height') ?? viewBox[3] ?? 0);
  // Each ramp starts where the one before it ends, under the plot.
  const tops = ramps.reduce<readonly number[]>(
    (starts, ramp) => [...starts, (starts.at(-1) ?? 0) + Number(ramp.getAttribute('height') ?? 0)],
    [plotHeight]
  );
  svg.append(
    ...ramps.map((ramp, at) =>
      drawRamp(ramp, {...look, top: tops[at] ?? plotHeight, id: `typerion-ramp-${at}`})
    )
  );
  const height = tops.at(-1) ?? plotHeight;
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', writeViewBox(viewBox, svg.getAttribute('width'), height));
}

/**
 * A copy of a ramp legend, placed under the plot at its left edge, and free to draw past its own box,
 * as its title does past its start.
 */
function drawRamp(
  ramp: Element,
  {
    isPlotScheme,
    chartFont,
    left,
    top,
    id
  }: {
    readonly isPlotScheme: boolean;
    readonly chartFont: string;
    readonly left: number;
    readonly top: number;
    readonly id: string;
  }
): Element {
  const drawn = ramp.cloneNode(true) as Element;
  drawn.setAttribute('x', String(left));
  drawn.setAttribute('y', String(top));
  drawn.setAttribute('overflow', 'visible');
  if (drawn.getAttribute('font-family') === PLOT_FONT) {
    drawn.setAttribute('font-family', chartFont);
  }
  const image = drawn.querySelector('image');
  if (isPlotScheme && image !== null) {
    image.replaceWith(computeGradientBar(ramp.ownerDocument, image, id));
  }
  return drawn;
}

/** A plot's view box, grown to `height` to hold its ramps. */
function writeViewBox(viewBox: readonly number[], width: string | null, height: number): string {
  return `${viewBox[0] ?? 0} ${viewBox[1] ?? 0} ${viewBox[2] ?? width} ${height}`;
}

/** A ramp's bar in the page's sequential scale, where Plot drew an image of its own scheme. */
function computeGradientBar(document: Document, image: Element, id: string): Element {
  const group = document.createElementNS(SVG_NAMESPACE, 'g');
  const gradient = document.createElementNS(SVG_NAMESPACE, 'linearGradient');
  gradient.setAttribute('id', id);
  const stops = Array.from({length: GRADIENT_STOPS + 1}, (_, stop) => {
    const at = document.createElementNS(SVG_NAMESPACE, 'stop');
    at.setAttribute('offset', String(stop / GRADIENT_STOPS));
    at.setAttribute('stop-color', computeSequentialColor(stop / GRADIENT_STOPS));
    return at;
  });
  gradient.append(...stops);
  const defs = document.createElementNS(SVG_NAMESPACE, 'defs');
  defs.append(gradient);
  const bar = document.createElementNS(SVG_NAMESPACE, 'rect');
  for (const name of ['x', 'y', 'width', 'height']) {
    bar.setAttribute(name, image.getAttribute(name) ?? '0');
  }
  bar.setAttribute('fill', `url(#${id})`);
  group.append(defs, bar);
  return group;
}

/** The page's sequential scale at a place along it, from 0 to 1, between its stops. */
function computeSequentialColor(place: number): string {
  const at = Math.min(1, Math.max(0, place)) * (SEQUENTIAL_COLORS.length - 1);
  const below = Math.floor(at);
  const from = SEQUENTIAL_COLORS[below] ?? SEQUENTIAL_COLORS[0];
  const to = SEQUENTIAL_COLORS[Math.min(below + 1, SEQUENTIAL_COLORS.length - 1)] ?? from;
  const mix = (channel: number): number => {
    const start = Number.parseInt(from.slice(1 + channel * 2, 3 + channel * 2), 16);
    const end = Number.parseInt(to.slice(1 + channel * 2, 3 + channel * 2), 16);
    return Math.round(start + (end - start) * (at - below));
  };
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}

/** A mark's element read for its details: where it is, its title, and the color that says its value. */
function readMark(
  element: Element,
  group: Element,
  shape: 'region' | 'waffle' | 'element'
): readonly ReadMark[] {
  if (element.tagName === 'pattern' || element.tagName === 'defs') {
    return [];
  }
  const said = {
    title: element.querySelector(':scope > title')?.textContent ?? undefined,
    paint: readPaint(element) ?? readPaint(group)
  };
  if (shape === 'waffle') {
    return readWaffleCell(element, said);
  }
  if (shape === 'region' || checkIsTitledOutline(element, said.title)) {
    return readRegion(element, said, shape);
  }
  return placeElement(element).map(place => ({...place, ...said, isRegion: false}));
}

/** A mark drawn as an outline, at its middle, a region's saying only its value. */
function readRegion(
  element: Element,
  said: {readonly title: string | undefined; readonly paint: string | undefined},
  shape: 'region' | 'element'
): readonly ReadMark[] {
  const region = placeRegion(element);
  if (region === undefined) {
    return [];
  }
  return [{...region, ...said, isRegion: shape === 'region'}];
}

/** A waffle's cell, with the area its squares cover, which says its value. */
function readWaffleCell(
  element: Element,
  said: {readonly title: string | undefined; readonly paint: string | undefined}
): readonly ReadMark[] {
  const region = placeRegion(element);
  if (region === undefined) {
    return [];
  }
  const area = Math.abs(computeArea(readPathPoints(element.getAttribute('d') ?? '')));
  return [{...region, ...said, isRegion: false, area}];
}

/** A titled outline drawn where it lies, as a geo shape is, which its title names whole. */
function checkIsTitledOutline(element: Element, title: string | undefined): boolean {
  return title !== undefined && element.tagName === 'path' && element.getAttribute('transform') === null;
}

/** The signed area a closed outline encloses, by the shoelace formula. */
function computeArea(points: readonly (readonly [number, number])[]): number {
  return (
    points.reduce((sum, [x1, y1], at) => {
      const [x2, y2] = points[(at + 1) % points.length] ?? [x1, y1];
      return sum + x1 * y2 - x2 * y1;
    }, 0) / 2
  );
}

/** A region's middle and box, from the points of its outline. */
function placeRegion(element: Element): Placed | undefined {
  const [dx, dy] = readOffset(element);
  const points = readPathPoints(element.getAttribute('d') ?? '');
  if (points.length === 0) {
    return undefined;
  }
  const xs = points.map(([px]) => dx + px);
  const ys = points.map(([, py]) => dy + py);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
  return {x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, box};
}

/** An element's own fill, or its stroke when it has none, as Plot paints a mark by its color. */
function readPaint(element: Element): string | undefined {
  const fill = element.getAttribute('fill');
  if (fill !== null && fill !== 'none' && !fill.startsWith('url(')) {
    return fill;
  }
  const stroke = element.getAttribute('stroke');
  return stroke !== null && stroke !== 'none' ? stroke : undefined;
}

/**
 * Reads a mark's color back as the value it stands for, through the figure's color scale: a category
 * whose color it is, or the number whose color is nearest, to a hundredth of the scale's span.
 */
function computeColorReader(color: PlotColorScale | undefined): (paint: string) => unknown {
  if (color === undefined) {
    return () => undefined;
  }
  const domain = color.domain ?? [];
  const isNumber = domain.length === 2 && domain.every(value => typeof value === 'number');
  if (!isNumber) {
    return paint => domain.find(category => color.apply(category) === paint);
  }
  const [low, high] = domain as readonly [number, number];
  const samples = Array.from(
    {length: COLOR_SAMPLES + 1},
    (_, at) => low + ((high - low) * at) / COLOR_SAMPLES
  );
  const colors = samples.map(value => readChannels(color.apply(value)));
  const step = 10 ** Math.floor(Math.log10(Math.abs(high - low) / STEPS_PER_SPAN || 1));
  return paint => {
    const target = readChannels(paint);
    if (target === undefined) {
      return undefined;
    }
    const distances = colors.map(channels => computeColorDistance(channels, target));
    const nearest = distances.indexOf(Math.min(...distances));
    const value = samples[nearest] ?? low;
    return Number((Math.round(value / step) * step).toFixed(Math.max(0, -Math.log10(step))));
  };
}

function computeColorDistance(channels: readonly number[] | undefined, target: readonly number[]): number {
  if (channels === undefined) {
    return Infinity;
  }
  return channels.reduce((sum, value, at) => sum + (value - (target[at] ?? 0)) ** 2, 0);
}

function readChannels(color: string): readonly number[] | undefined {
  const found = RGB_PATTERN.exec(color.trim());
  return found === null ? undefined : [Number(found[1]), Number(found[2]), Number(found[3])];
}

/**
 * True for a number scale in Plot's default scheme, turbo. Plot's figure keeps the same scale whether
 * its author named turbo or nothing, so a turbo the author chose is repainted too.
 */
function checkIsPlotScheme(color: PlotColorScale | undefined): color is PlotColorScale {
  const domain = color?.domain ?? [];
  if (color === undefined || domain.length !== 2 || !domain.every(value => typeof value === 'number')) {
    return false;
  }
  return color.apply(domain[0]) === PLOT_SCHEME_ENDS[0] && color.apply(domain[1]) === PLOT_SCHEME_ENDS[1];
}

/**
 * @sideEffect Repaints each mark drawn from Plot's default scheme in the page's sequential scale, at the
 * same place along it, so a Plot figure's colors match every other chart's. A color the scheme didn't
 * draw keeps its paint.
 */
function paintSequential(groups: readonly Element[], color: PlotColorScale): void {
  const [low, high] = (color.domain ?? []) as readonly [number, number];
  const samples = Array.from({length: COLOR_SAMPLES + 1}, (_, at) =>
    readChannels(color.apply(low + ((high - low) * at) / COLOR_SAMPLES))
  );
  const placeOf = (paint: string): number | undefined => {
    const target = readChannels(paint);
    if (target === undefined) {
      return undefined;
    }
    const distances = samples.map(channels => computeColorDistance(channels, target));
    const nearest = Math.min(...distances);
    return nearest > SCHEME_MATCH_DISTANCE ? undefined : distances.indexOf(nearest) / COLOR_SAMPLES;
  };
  for (const element of groups.flatMap(group => [group, ...group.querySelectorAll('*')])) {
    for (const attribute of ['fill', 'stroke']) {
      const paint = element.getAttribute(attribute);
      const place = paint === null ? undefined : placeOf(paint);
      if (place !== undefined) {
        element.setAttribute(attribute, computeSequentialColor(place));
      }
    }
  }
}

/**
 * @sideEffect Repaints the categories of a color scale in Plot's own default scheme, observable10, in
 * the page's category colors, each category taking the page's color at its place, as Vega's do.
 */
function paintCategories(groups: readonly Element[], color: PlotColorScale | undefined): void {
  const range = (color?.range ?? []).map(value => String(value).toLowerCase());
  if (range.length === 0 || !range.every((value, at) => value === PLOT_CATEGORIES[at])) {
    return;
  }
  const byPlotColor = new Map(PLOT_CATEGORIES.map((value, at) => [value, CATEGORY_COLORS[at] ?? value]));
  for (const element of groups.flatMap(group => [group, ...group.querySelectorAll('*')])) {
    for (const attribute of ['fill', 'stroke']) {
      const paint = element.getAttribute(attribute)?.toLowerCase();
      const page = paint === undefined ? undefined : byPlotColor.get(paint);
      if (page !== undefined) {
        element.setAttribute(attribute, page);
      }
    }
  }
}

/**
 * @sideEffect Paints a data mark Plot drew in the text's color in the page's first category color, as
 * every other library draws a lone series. An axis keeps the text's color.
 */
function paintLoneMarks(groups: readonly Element[]): void {
  for (const group of groups) {
    const kind = group.getAttribute('aria-label') ?? '';
    if (!DATA_MARKS.has(kind) && !REGION_MARKS.has(kind)) {
      continue;
    }
    for (const element of [group, ...group.querySelectorAll('*')]) {
      for (const attribute of ['fill', 'stroke']) {
        if (element.getAttribute(attribute) === 'currentColor') {
          element.setAttribute(attribute, CATEGORY_COLORS[0]);
        }
      }
    }
  }
}

/** A line of a mark's title, `Days: 25`, as a row's column and value, or the whole line as its text. */
function splitTitleLine(line: string): readonly [string, unknown] {
  const at = line.indexOf(': ');
  if (at === -1) {
    return ['Name', line.trim()];
  }
  const value = line.slice(at + 2).trim();
  const number = Number(value);
  return [line.slice(0, at).trim(), value !== '' && Number.isFinite(number) ? number : value];
}

/** One of a figure's scales as a pick map's axis, and as the axis a reader picks along. */
function readScaleAxis(
  scale: PlotScale,
  channel: 'x' | 'y',
  title: string
): {readonly map: SvgAxisMap; readonly axis: ChartPickAxis} {
  if (scale.invert === undefined) {
    return readBandAxis(scale, channel, title);
  }
  const domain = (scale.domain ?? []).map(value => (value instanceof Date ? value.getTime() : Number(value)));
  const ends = [domain[0] ?? 0, domain.at(-1) ?? 0] as const;
  const extent = [Math.min(...ends), Math.max(...ends)] as const;
  const map: SvgAxisMap = {
    kind: 'continuous',
    domain: ends,
    range: readRange(scale),
    scale: scale.type === 'log' ? 'log' : 'linear'
  };
  if (scale.type === 'utc' || scale.type === 'time') {
    return {
      map,
      axis: {channel, kind: 'time', title, extent, isDays: extent.every(at => at % DAY_MS === 0)}
    };
  }
  return {map, axis: {channel, kind: 'number', title, extent}};
}

/** A band scale as a pick map's bands, one a category, and as the axis of its categories. */
function readBandAxis(
  scale: PlotScale,
  channel: 'x' | 'y',
  title: string
): {readonly map: SvgAxisMap; readonly axis: ChartPickAxis} {
  const width = scale.bandwidth ?? 0;
  const categories = (scale.domain ?? []).filter(
    (category): category is ChartCategory => typeof category === 'string' || typeof category === 'number'
  );
  if (categories.length > MAX_PICK_BANDS) {
    throw new RangeError(
      `${AXIS_NAMES[channel]} has more than 10,000 categories, the most a chart can pick along. Plot fewer categories, or draw it without a pick.`
    );
  }
  const bands = categories.map(category => ({
    category,
    start: scale.apply(category),
    end: scale.apply(category) + width
  }));
  return {
    map: {kind: 'bands', bands},
    axis: {channel, kind: 'category', title, categories, isOrdered: false}
  };
}

/** A scale's ends in the SVG, or none for an axis the figure lacks. */
function readRange(scale: PlotScale | undefined): readonly [number, number] {
  const range = scale?.range ?? [0, 0];
  return [range[0] ?? 0, range.at(-1) ?? 0];
}

/** A missing scale still spans the figure, so a one-axis plot has room to start a brush. */
function readPlotRange(
  scale: PlotScale | undefined,
  svg: Element,
  channel: 'x' | 'y'
): readonly [number, number] {
  if (scale !== undefined) {
    return readRange(scale);
  }
  const viewBox = svg.getAttribute('viewBox');
  const bounds =
    viewBox === null
      ? [0, 0, Number(svg.getAttribute('width')), Number(svg.getAttribute('height'))]
      : viewBox
          .trim()
          .split(/[\s,]+/)
          .map(Number);
  const position = channel === 'x' ? 0 : 1;
  const start = bounds[position] ?? 0;
  const size = bounds[position + 2] ?? 0;
  if (!Number.isFinite(start) || !Number.isFinite(size) || size <= 0) {
    throw new TypeError('This Plot figure has no plot to show.');
  }
  return [start, start + size];
}

/**
 * Where an element of a mark lies in the SVG, counting the translations of the groups it sits in: a
 * dot at its center, a bar or cell at its top middle with its box, a line at each of its points.
 */
function placeElement(element: Element): readonly Placed[] {
  const [dx, dy] = readOffset(element);
  const number = (name: string): number => Number(element.getAttribute(name) ?? 0);
  if (element.tagName === 'circle') {
    return [{x: dx + number('cx'), y: dy + number('cy')}];
  }
  if (element.tagName === 'rect') {
    const left = dx + number('x');
    const top = dy + number('y');
    const box = [left, top, left + number('width'), top + number('height')] as const;
    return [{x: left + number('width') / 2, y: top, box}];
  }
  if (element.tagName !== 'path') {
    return [];
  }
  // A dot drawn as a symbol is a path moved to its place, and a line is a path through its points.
  if (element.getAttribute('transform') !== null) {
    return [{x: dx, y: dy}];
  }
  return readPathPoints(element.getAttribute('d') ?? '').map(([px, py]) => ({x: dx + px, y: dy + py}));
}

/** The total translation of an element and the groups around it, up to its SVG. */
function readOffset(element: Element): readonly [number, number] {
  return readAncestry(element)
    .map(at => /translate\(\s*([-\d.e]+)(?:[ ,]+([-\d.e]+))?\s*\)/.exec(at.getAttribute('transform') ?? ''))
    .reduce<readonly [number, number]>(
      ([x, y], found) => (found === null ? [x, y] : [x + Number(found[1]), y + Number(found[2] ?? 0)]),
      [0, 0]
    );
}

/** An element and each group around it, up to but not including its SVG. */
function readAncestry(element: Element): readonly Element[] {
  const parent = element.parentElement;
  if (element.tagName === 'svg') {
    return [];
  }
  if (parent === null) {
    return [element];
  }
  return [element, ...readAncestry(parent)];
}

/** The points a line's path runs through, from its absolute moves and lines, as Plot writes them. */
function readPathPoints(data: string): readonly (readonly [number, number])[] {
  return [...data.matchAll(/[ML]\s*([-\d.e]+)[ ,]([-\d.e]+)/g)].map(
    ([, px, py]) => [Number(px), Number(py)] as const
  );
}

/**
 * A place along a scale, as its value: a category whose band holds it, or a number or date inverted
 * from the scale and rounded to a hundredth of its span. `undefined` for an axis the figure lacks.
 */
function readValue(scale: PlotScale | undefined, at: number, steps = STEPS_PER_SPAN): unknown {
  if (scale === undefined) {
    return undefined;
  }
  if (scale.invert === undefined) {
    return readCategory(scale, at);
  }
  const value = scale.invert(at);
  const domain = (scale.domain ?? []).map(Number);
  const span = Math.abs((domain.at(-1) ?? 0) - (domain[0] ?? 0));
  if (value instanceof Date) {
    return roundDate(value, span, steps);
  }
  const step = span > 0 ? 10 ** Math.floor(Math.log10(span / steps)) : 1;
  const rounded = Number((Math.round(Number(value) / step) * step).toFixed(Math.max(0, -Math.log10(step))));
  // A mark drawn a hair past zero inverts to a tiny negative, which rounds to -0. Its row says 0.
  return rounded === 0 ? 0 : rounded;
}

/** The category whose band's middle lies nearest a place along a band scale. */
function readCategory(scale: PlotScale, at: number): unknown {
  const width = scale.bandwidth ?? 0;
  const domain = scale.domain ?? [];
  const distances = domain.map(category => Math.abs(scale.apply(category) + width / 2 - at));
  return domain[distances.indexOf(Math.min(...distances))];
}

/** A date scale's points are days, once it spans weeks. */
function roundDate(value: Date, span: number, steps: number): Date {
  if (span > (steps * DAY_MS) / 10) {
    return new Date(Math.round(value.getTime() / DAY_MS) * DAY_MS);
  }
  return value;
}

/** A date as its ISO day, or its moment when it falls within a day. */
function writeDay(value: Date): string {
  return value.getTime() % DAY_MS === 0 ? value.toISOString().slice(0, 10) : value.toISOString();
}

/**
 * An axis's title, as hover details and a pick name it: the label Plot keeps on its scale, else the one
 * it drew, without the arrow it points along the axis with. `undefined` for an axis with neither.
 */
function readAxisTitle(
  scale: PlotScale | undefined,
  svg: Element | undefined,
  channel: 'x' | 'y'
): string | undefined {
  const drawn = svg?.querySelector(`g[aria-label="${channel}-axis label"] text`)?.textContent ?? '';
  const label = scale?.label ?? drawn.replaceAll(/[↑↓←→]/g, '').trim();
  return label === '' ? undefined : computeHoverName(label);
}

/** A span along a number or date scale, as its two ends joined by an en dash, as Vega says a bin. */
function readSpan(scale: PlotScale, from: number, to: number): string {
  // Plot insets each bar a little from its bin's edges, so its ends are said to a tenth of the span.
  const low = readValue(scale, from, SPAN_STEPS);
  const high = readValue(scale, to, SPAN_STEPS);
  return `${sayValue(low)} – ${sayValue(high)}`;
}

/** A value as every chart's details say it, in the reader's locale: a day as Dec 31, 2025. */
function sayValue(value: unknown): string {
  if (value instanceof Date) {
    return value.getTime() % DAY_MS === 0
      ? new Intl.DateTimeFormat(navigator.language, DAY_OPTIONS).format(value)
      : value.toISOString();
  }
  if (typeof value === 'number') {
    return formatHoverNumber(value, undefined);
  }
  return String(value);
}
