import {computeAxesName} from '#/sandbox/display/chartName.ts';
import type {ChartPickAxis, ChartPickChannel} from '#/schemas/chartPicks.ts';
import {CATEGORY_COLORS, SEQUENTIAL_COLORS, STEP_COLORS} from '#/theme.ts';

/*
 * Types.
 */

export type ChartLook = {
  readonly font: string;
  readonly ink: string;
  readonly grid: string;
  readonly isNarrow: boolean;
  /** The plotly.js release that draws the figure, such as `4.1.1`. */
  readonly version: string;
  /** Whether the reader points with a finger, whose one-finger drag scrolls the page. */
  readonly isCoarse: boolean;
  /** The axes a reader picks along, when the chart picks, which a drag then selects across. */
  readonly pickChannels: readonly ChartPickChannel[] | undefined;
  /** The page's accent, which a pick's box is drawn in, as a Vega chart's brush is. */
  readonly accent: string;
  /** The width the figure is drawn in, which a long title wraps to. */
  readonly width: number;
  /** A line's width in pixels, in a CSS `font`, as the page draws it. */
  readonly measureText: (text: string, font: string) => number;
};

export type PlotlyLayout = Readonly<Record<string, unknown>>;

/** A title's layout, and the height its lines past the first add above the plot. */
type ChartTitle = {readonly layout: PlotlyLayout; readonly extraHeight: number};

/** plotly.py's form of a NumPy array in JSON: its type and its bytes in base64, as plotly.js reads it. */
type TypedArraySpec = {readonly dtype: string; readonly bdata: string};

/*
 * Constants.
 */

/**
 * The trace types that color each value along a scale of their own, as a heat map's cells do. plotly.js
 * gives them a red to blue scale where the trace names none, rather than the layout's default.
 */
const SCALED_TRACES = [
  'heatmap',
  'contour',
  'histogram2d',
  'histogram2dcontour',
  'surface',
  'isosurface',
  'volume',
  'mesh3d',
  'cone',
  'streamtube'
] as const;

const PART_KINDS: Readonly<Record<string, string>> = {
  treemap: 'Treemap',
  sunburst: 'Sunburst',
  icicle: 'Icicle'
};
const TITLE_MARKUP = /<[^>]*>/g;
/** Parsed layouts stay immutable for the lifetime of their owned figure. */
const AUTHORED_LAYOUTS = new WeakMap<PlotlyLayout, PlotlyLayout>();
/** Authored trace defaults and palettes are not layout ink roles. */
const AUTHORED_PAINT_FIELDS: Readonly<Record<string, true>> = {data: true, colorway: true, colorscale: true};
const TYPED_ARRAYS = {
  f8: Float64Array,
  f4: Float32Array,
  i4: Int32Array,
  i2: Int16Array,
  i1: Int8Array,
  u4: Uint32Array,
  u2: Uint16Array,
  u1: Uint8Array
} as const;

const POINT_ROW_FIELDS: Readonly<Record<string, readonly string[] | undefined>> = {
  scatter: ['x', 'y'],
  scattergl: ['x', 'y'],
  pie: ['labels', 'values'],
  scattergeo: ['lon', 'lat', 'locations'],
  choropleth: ['locations', 'z'],
  treemap: ['labels', 'parents', 'values', 'ids']
};
const BASE64_BLOCK_CHARACTERS = 4;
const BASE64_BLOCK_BYTES = 3;
const BASE64_DATA = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const ZONE_PATTERN = /(Z|[+-]\d{2}:?\d{2})$/;
const DAY_LENGTH = 'YYYY-MM-DD'.length;

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[ T].*)?$/;
const FLAT_TRACES: ReadonlySet<string> = new Set([
  'scatter',
  'scattergl',
  'bar',
  'box',
  'violin',
  'histogram',
  'heatmap',
  'contour',
  'funnel',
  'waterfall'
]);
const SCENE_AXES = ['xaxis', 'yaxis', 'zaxis'] as const;

/** The band at the top that Plotly's mode bar sits in, so it never covers the title. */
const MODE_BAR_BAND = 32;

/** A title's line, at Vega's title size, with the gap under it. */
const TITLE_BAND = 28;

/** The breadcrumb bar a treemap or an icicle draws above its boxes, which a title sits above. */
const PATH_BAR_BAND = 24;

/** The trace types that draw a breadcrumb bar above their plot. */
const PATH_BAR_TRACES: Readonly<Record<string, true>> = {treemap: true, icicle: true};
const TITLE_SIZE = 13;

/** plotly.js's gap from one line of a title to the next, in the title's font size. */
const TITLE_LINE_SPACING = 1.3;

/** Room each side of a wrapped title, so a line measured a little short still fits. */
const TITLE_INSET = 8;

/** plotly.js's own margins, which a title placed on the plot's paper sits between. */
const DEFAULT_SIDE_MARGIN = 80;

/**
 * A narrow chart's side margins before its axes grow them to fit their labels and titles. plotly.js's
 * own 80 px each side would leave a phone's plot a sliver.
 */
const NARROW_SIDE_MARGIN = 8;

/** Where plotly.js anchors a title whose `xanchor` is `auto`, by the thirds of its `x`. */
const AUTO_ANCHOR_THIRD = 1 / 3;
/** The first plotly.js release whose fonts take a weight. */
const FONT_WEIGHT_MAJOR = 3;

/**
 * A chart's height for its width when the author sets none: R's chart's shape, 7 by 4.5, so charts
 * from either language match, between a phone's least and Plotly's own default.
 */
const HEIGHT_RATIO = 4.5 / 7;
const MIN_HEIGHT = 280;
const SCENE_HEIGHT_RATIO = 0.9;
const MAX_HEIGHT = 450;

/** A wide frame's width, where a figure's title, legend and ticks take their wide layout. */
const WIDE_LAYOUT_WIDTH = 900;
const WIDE_LAYOUT_HEIGHT = MAX_HEIGHT;

/** The custom property a figure grows by, past the height its width gives it. */
const PLOT_GROWTH_PROPERTY = '--plot-growth';

/** Where a 3D scene's camera starts when the author sets none: Plotly's own, at 1.25, moved back. */
const SCENE_EYE = {x: 1.6, y: 1.6, z: 1.1} as const;

/** How faint a pick's box is filled, as a Vega chart's brush is. */
const PICK_FILL_OPACITY = 0.14;

/** A mode bar's idle buttons, as faint as a muted label beside the ink of the one in use. */
const IDLE_OPACITY = 0.45;

/** How strongly a Sankey's bands show the ink, faint under the nodes they join. */
const WASH_OPACITY = 0.25;

const RGB_PATTERN = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/;

const REMOVED_MODE_BAR_BUTTONS = [
  'toImage',
  'zoomIn2d',
  'zoomOut2d',
  'autoScale2d',
  'resetScale2d',
  'resetCameraDefault3d',
  'resetViews',
  'toggleSpikelines',
  'hoverClosestCartesian',
  'hoverCompareCartesian',
  'resetCameraLastSave3d',
  'hoverClosest3d',
  'hoverClosestGl2d',
  'hoverClosestPie',
  'sendDataToCloud',
  'sendChartToCloud',
  'downloadJson'
] as const;

/** Plotly's lasso button, which takes marks as a pick of points does. */
const LASSO_BUTTON = 'lasso2d';

/** Plotly's box select button, which takes marks, or a range along an axis. */
const BOX_BUTTON = 'select2d';

/**
 * The frame's own rules for Plotly. Its mode bar's icons stay in a row, since the frame draws an SVG as
 * a block, which stacks them in a column in plotly.js 2. A plot's height follows its width in CSS, so
 * the frame takes its height in the same layout as its width, before plotly.js redraws to fill it. The
 * page's record of each frame's height reads it that way, at every width. A figure stays hidden while
 * plotly.js lays it out the first time, so it shows once, at the height its narrow lines add.
 */
export const PLOTLY_CSS = `
.js-plotly-plot .modebar-btn svg { display: inline; }
[data-plotly-figure] { position: relative; container-type: inline-size; }
[data-laying-out] { visibility: hidden; }
[data-wide-probe] { position: absolute; width: 0; height: 0; overflow: hidden; visibility: hidden; }
[data-plot-shape="flat"] { height: calc(${computeHeightRule(HEIGHT_RATIO)} + var(${PLOT_GROWTH_PROPERTY}, 0px)); }
[data-plot-shape="scene"] { height: ${computeHeightRule(SCENE_HEIGHT_RATIO)}; }
[data-gestures] { touch-action: pan-x pan-y; -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; }
`;

/*
 * Helpers.
 */

/** Replaces R's layout inks while leaving authored trace and template-data colors intact. */
export function computePlotlyLayoutInPage<T>(
  value: T,
  inks: {readonly ink: string; readonly grid: string},
  look: ChartLook
): T {
  if (value === inks.ink) {
    return look.ink as T;
  }
  if (value === inks.grid) {
    return look.grid as T;
  }
  if (Array.isArray(value)) {
    return recolorLayoutArray(value, inks, look) as T;
  }
  if (checkIsRecord(value)) {
    return recolorLayoutRecord(value, inks, look) as T;
  }
  return value;
}

export function readDate(value: string): number {
  let written = value;
  if (value.length > DAY_LENGTH) {
    written = value.replace(ZONE_PATTERN, '');
  }
  let time = '';
  if (written.length === DAY_LENGTH) {
    time = 'T00:00:00';
  }
  return Date.parse(`${written.replace(' ', 'T')}${time}Z`);
}

/** Reads native axes and named series before a language returns its first pick. */
export function computePlotlyAxes(
  traces: readonly Readonly<Record<string, unknown>>[],
  layout: PlotlyLayout,
  channels: readonly unknown[]
): readonly ChartPickAxis[] {
  const authored = readAuthoredLayout(layout);
  return channels.map(channel =>
    channel === 'color'
      ? computePlotlySeriesAxis(traces, authored)
      : computePlotlyAxis(traces, authored, channel)
  );
}

function computePlotlyAxis(
  traces: readonly Readonly<Record<string, unknown>>[],
  layout: PlotlyLayout,
  channel: unknown
): ChartPickAxis {
  if (channel !== 'x' && channel !== 'y') {
    throw new TypeError(
      "A Plotly axis pick must be 'x', 'y', 'xy' or 'color'. Use 'point' or 'points' for marks."
    );
  }
  const axis = readRecord(layout[`${channel}axis`]);
  const values = traces.flatMap(trace => {
    const traceType = typeof trace.type === 'string' ? trace.type : 'scatter';
    if (!FLAT_TRACES.has(traceType) || (trace[`${channel}axis`] ?? channel) !== channel) {
      return [];
    }
    return Array.from(decodeValues(trace[channel])).filter(
      (value): value is number | string =>
        (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'string'
    );
  });
  if (values.length === 0) {
    throw new TypeError(`This Plotly chart has no ${channel} axis values. Use chart without pick.`);
  }
  const title = readAxisTitle(axis) ?? channel;
  const kind = computePickAxisKind(axis.type, values);
  if (kind === 'category') {
    const categories =
      axis.categoryorder === 'array' && Array.isArray(axis.categoryarray)
        ? axis.categoryarray
        : [...new Set(values)];
    return {channel, kind, title, categories, isOrdered: false};
  }
  const numbers = values.map(value => {
    if (kind === 'time' && typeof value === 'string') {
      return readDate(value);
    }
    return Number(value);
  });
  const extent = computeExtent(numbers);
  if (kind === 'time') {
    const isDays = values.every(value =>
      typeof value === 'number' ? value % DAY_MS === 0 : value.length === DAY_LENGTH
    );
    return {channel, kind, title, extent, isDays};
  }
  return {channel, kind, title, extent};
}

function computePlotlySeriesAxis(
  traces: readonly Readonly<Record<string, unknown>>[],
  layout: PlotlyLayout
): ChartPickAxis {
  const categories = [
    ...new Set(
      traces.flatMap(trace => (typeof trace.name === 'string' && trace.name !== '' ? [trace.name] : []))
    )
  ];
  if (categories.length === 0) {
    throw new TypeError("pick='color' needs named Plotly series. Give each trace a name.");
  }
  return {
    channel: 'color',
    kind: 'category',
    title: readAxisTitle(readRecord(layout.legend)) ?? 'Series',
    categories,
    isOrdered: false
  };
}

function computePickAxisKind(
  type: unknown,
  values: readonly (number | string)[]
): 'category' | 'time' | 'number' {
  if (type === 'category' || type === 'multicategory') {
    return 'category';
  }
  if (type === 'date') {
    return 'time';
  }
  if (type === 'linear' || type === 'log' || values.every(value => typeof value === 'number')) {
    return 'number';
  }
  return values.every(value => typeof value === 'string' && DATE_PATTERN.test(value)) ? 'time' : 'category';
}

function computeExtent(values: readonly number[]): readonly [number, number] {
  return values.reduce<readonly [number, number]>(
    ([low, high], value) => [Math.min(low, value), Math.max(high, value)],
    [Infinity, -Infinity]
  );
}

/** Counts original trace rows, including inputs whose marks Plotly does not currently paint. */
export function readPlotlyPointCount(trace: Readonly<Record<string, unknown>>): number {
  const kind = typeof trace.type === 'string' ? trace.type : 'scatter';
  const fields = POINT_ROW_FIELDS[kind];
  if (fields === undefined) {
    throw new TypeError(`Point picks don't support the Plotly trace type ${kind}.`);
  }
  let count = 0;
  for (const field of fields) {
    count = Math.max(count, readValueCount(trace[field]));
  }
  return count;
}

function readValueCount(value: unknown): number {
  if (Array.isArray(value)) {
    return value.length;
  }
  if (ArrayBuffer.isView(value) && 'length' in value && typeof value.length === 'number') {
    return value.length;
  }
  const spec = value as TypedArraySpec | undefined;
  if (typeof spec?.bdata !== 'string' || !Object.hasOwn(TYPED_ARRAYS, spec.dtype)) {
    return 0;
  }
  if (!BASE64_DATA.test(spec.bdata)) {
    throw new TypeError('Plotly point data has invalid base64 bytes.');
  }
  const padding = readBase64Padding(spec.bdata);
  const bytes = (spec.bdata.length / BASE64_BLOCK_CHARACTERS) * BASE64_BLOCK_BYTES - padding;
  return computeTypedCount(bytes, spec.dtype as keyof typeof TYPED_ARRAYS);
}

function readBase64Padding(encoded: string): number {
  if (encoded.endsWith('==')) {
    return 2;
  }
  return encoded.endsWith('=') ? 1 : 0;
}

function computeTypedCount(bytes: number, kind: keyof typeof TYPED_ARRAYS): number {
  const count = bytes / TYPED_ARRAYS[kind].BYTES_PER_ELEMENT;
  if (!Number.isSafeInteger(count)) {
    throw new TypeError('Plotly point data does not contain complete typed values.');
  }
  return count;
}

function decodeValues(value: unknown): Iterable<unknown> {
  if (Array.isArray(value)) {
    return value;
  }
  const spec = value as TypedArraySpec | undefined;
  if (typeof spec?.bdata !== 'string' || !Object.hasOwn(TYPED_ARRAYS, spec.dtype)) {
    return [];
  }
  const bytes = Uint8Array.from(atob(spec.bdata), character => character.charCodeAt(0));
  return new TYPED_ARRAYS[spec.dtype as keyof typeof TYPED_ARRAYS](bytes.buffer);
}

export function setPlotGrowth(plot: HTMLElement, growth: number): void {
  plot.style.setProperty(PLOT_GROWTH_PROPERTY, `${growth}px`);
}

/** How the figure's plot is sized, which the frame marks it with for `PLOTLY_CSS`. */
export function computePlotShape(layout: PlotlyLayout): 'flat' | 'scene' | 'authored' {
  const authored = readAuthoredLayout(layout);
  if (typeof authored.height === 'number') {
    return 'authored';
  }
  return authored.scene !== undefined && !checkHasFlatAxes(authored) ? 'scene' : 'flat';
}

export function computePlotlyName(
  layout: PlotlyLayout,
  alt: string | undefined,
  traces: readonly unknown[]
): string {
  if (alt !== undefined && alt.trim() !== '') {
    return alt;
  }
  const authored = readAuthoredLayout(layout);
  const words = readTitleText(authored).replace(TITLE_MARKUP, ' ').replace(/\s+/g, ' ').trim();
  const drawn = computeDrawnName(authored, traces);
  return words === '' ? drawn : `${words}. ${drawn}`;
}

/** A figure's name from what its first trace draws, for one with no alt and no title. */
function computeDrawnName(layout: PlotlyLayout, traces: readonly unknown[]): string {
  const trace = readRecord(traces[0]);
  const part = computePartName(trace);
  if (part !== undefined) {
    return part;
  }
  const flow = computeFlowName(trace);
  if (flow !== undefined) {
    return flow;
  }
  const type = typeof trace.type === 'string' ? trace.type : 'scatter';
  const axes = computeAxesName(readAxisTitle(layout.xaxis), readAxisTitle(layout.yaxis));
  return axes === 'Chart' ? `${type} chart` : `${type} chart ${axes.slice('Chart '.length)}`;
}

function readAxisTitle(axis: unknown): string | undefined {
  const title = readRecord(axis).title;
  const text = checkIsRecord(title) ? title.text : title;
  if (typeof text === 'string') {
    return text.replace(TITLE_MARKUP, ' ').trim();
  }
  return undefined;
}

function readTexts(values: unknown): readonly string[] {
  return Array.from(decodeValues(values), value => String(value));
}

function readNumbers(values: unknown): readonly number[] {
  const numbers: number[] = [];
  for (const value of decodeValues(values)) {
    if (typeof value === 'number') {
      numbers.push(value);
    }
  }
  return numbers;
}

/** Native templates inherit page defaults while retaining every authored layout and trace option. */
export function computePlotlyLayout(
  layout: PlotlyLayout,
  look: ChartLook,
  traces: readonly unknown[]
): PlotlyLayout {
  const authored = readAuthoredLayout(layout);
  const scale = computePlotlyScale();
  const axisLook = {
    color: look.ink,
    gridcolor: look.grid,
    linecolor: look.grid,
    zerolinecolor: look.grid,
    automargin: true
  };
  const pathBar = computePathBar(traces);
  const sides = computeSideMargins(readRecord(authored.margin), look);
  const title = computeTitle({...authored, margin: sides}, look, pathBar);
  const isSceneOnly = authored.scene !== undefined && !checkHasFlatAxes(authored);
  const sankey: Record<string, unknown> = {link: {color: computeFaded(look.ink, WASH_OPACITY)}};
  if (look.isCoarse) {
    sankey.arrangement = 'fixed';
  }
  const pageLayout: Record<string, unknown> = {
    colorway: CATEGORY_COLORS,
    font: {family: look.font, color: look.ink},
    colorscale: {sequential: scale, sequentialminus: scale, diverging: scale},
    paper_bgcolor: 'transparent',
    plot_bgcolor: 'transparent',
    autosize: true,
    xaxis: {...axisLook},
    yaxis: {...axisLook},
    scene: {
      camera: {eye: SCENE_EYE},
      ...Object.fromEntries(
        SCENE_AXES.map(axis => [axis, {...axisLook, backgroundcolor: 'transparent', showbackground: false}])
      )
    }
  };
  if (authored.paper_bgcolor === undefined) {
    pageLayout.modebar = {
      bgcolor: 'transparent',
      color: computeFaded(look.ink, IDLE_OPACITY),
      activecolor: look.ink
    };
  }
  const pageTemplate = {
    layout: pageLayout,
    data: {
      ...Object.fromEntries(SCALED_TRACES.map(type => [type, [{colorscale: scale}]])),
      sankey: [sankey],
      waterfall: [
        {
          increasing: {marker: {color: STEP_COLORS.rise}},
          decreasing: {marker: {color: STEP_COLORS.fall}},
          totals: {marker: {color: STEP_COLORS.total}}
        }
      ]
    }
  };
  const drawn: Record<string, unknown> = {
    ...layout,
    template: inheritPlotlyTemplate(readRecord(layout.template), pageTemplate),
    margin: computeMargin(sides, title, isSceneOnly, pathBar),
    ...computeDragMode(look)
  };
  if (title !== undefined) {
    drawn.title = title.layout;
  }
  if (typeof authored.height === 'number') {
    drawn.height = authored.height;
  }
  if (look.isNarrow) {
    drawn.legend = computeNarrowLegend(readRecord(authored.legend));
  }
  if (look.isCoarse && authored.scene !== undefined) {
    drawn.scene = {...readRecord(layout.scene), dragmode: false};
  }
  return drawn;
}

export function computeWidePlotlyLayout(
  layout: PlotlyLayout,
  look: ChartLook,
  traces: readonly unknown[]
): PlotlyLayout {
  const wideLook = {...look, isNarrow: false, width: WIDE_LAYOUT_WIDTH};
  const wide = computePlotlyLayout(layout, wideLook, traces);
  const authored = readAuthoredLayout(layout);
  const height = typeof authored.height === 'number' ? authored.height : WIDE_LAYOUT_HEIGHT;
  return {
    ...wide,
    autosize: false,
    width: WIDE_LAYOUT_WIDTH,
    height,
    xaxis: {tickangle: 0, ...readRecord(wide.xaxis)}
  };
}

function computeDragMode(look: ChartLook): PlotlyLayout {
  if (look.pickChannels !== undefined) {
    return {
      dragmode: computePickDrag(look),
      selectdirection: computeSelectDirection(look.pickChannels),
      // A box being drawn, and one drawn, in the accent, with a faint fill, as a Vega chart's brush is.
      newselection: {line: {color: look.accent, width: 1, dash: 'solid'}},
      activeselection: {fillcolor: look.accent, opacity: PICK_FILL_OPACITY}
    };
  }
  if (look.isCoarse) {
    return {dragmode: false};
  }
  return {};
}

/** A chart that picks points lassoes them, and one that picks along an axis selects with a box. */
function computePickDrag(look: ChartLook): false | 'lasso' | 'select' {
  if (look.isCoarse) {
    return false;
  }
  return look.pickChannels?.includes('points') === true ? 'lasso' : 'select';
}

/**
 * The mode bar buttons the frame leaves out of a chart. A chart that picks keeps only the selects its
 * pick reads: the lasso and box for points, and the box along an axis. A lasso on any other pick takes
 * nothing, and Plotly then dims the marks outside it until the reader clears it. A chart with no pick
 * keeps Plotly's own buttons.
 */
export function computeRemovedModeBarButtons(
  channels: readonly ChartPickChannel[] | undefined
): readonly string[] {
  if (channels === undefined) {
    return REMOVED_MODE_BAR_BUTTONS;
  }
  const removed: string[] = [...REMOVED_MODE_BAR_BUTTONS];
  const isPoints = channels.includes('points');
  const isAxis = channels.includes('x') || channels.includes('y');
  if (!isPoints) {
    removed.push(LASSO_BUTTON);
  }
  if (!isPoints && !isAxis) {
    removed.push(BOX_BUTTON);
  }
  return removed;
}

/** Plotly's box select along the picked axes: across x, up y, or both. */
function computeSelectDirection(channels: readonly ChartPickChannel[]): 'h' | 'v' | 'any' {
  if (channels.length === 2) {
    return 'any';
  }
  return channels[0] === 'y' ? 'v' : 'h';
}

export function computePlotlyTitle(
  layout: PlotlyLayout,
  look: ChartLook
): {readonly text: string; readonly extraHeight: number} | undefined {
  const authored = readAuthoredLayout(layout);
  const margin = computeSideMargins(readRecord(authored.margin), look);
  const title = computeTitle({...authored, margin}, look, 0);
  if (title === undefined) {
    return undefined;
  }
  return {text: String(title.layout.text), extraHeight: title.extraHeight};
}

/** The author's margin, with a narrow chart's sides small enough to leave its plot room. */
function computeSideMargins(margin: PlotlyLayout, look: ChartLook): PlotlyLayout {
  if (!look.isNarrow) {
    return margin;
  }
  return {l: NARROW_SIDE_MARGIN, r: NARROW_SIDE_MARGIN, ...margin};
}

/** The author's margin, with room at the top for the mode bar, and for each line of the title under it. */
function computeMargin(
  margin: PlotlyLayout,
  title: ChartTitle | undefined,
  isSceneOnly: boolean,
  pathBar: number
): PlotlyLayout {
  let least = MODE_BAR_BAND;
  if (title !== undefined) {
    least += TITLE_BAND + pathBar + title.extraHeight;
  }
  let top = least;
  if (typeof margin.t === 'number') {
    top = Math.max(margin.t, least);
  }
  // A scene owns its axes inside the box, so flat-plot margins would waste its room.
  if (isSceneOnly) {
    return {l: 0, r: 0, b: 0, ...margin, t: top};
  }
  return {...margin, t: top};
}

/** Whether the layout names a flat plot's axis, as a figure with a 3D scene alone doesn't. */
function checkHasFlatAxes(layout: PlotlyLayout): boolean {
  return Object.keys(layout).some(key => /^[xy]axis\d*$/.test(key));
}

/**
 * A title just above the plot, and above a treemap's breadcrumb bar, under the mode bar's band, in
 * Vega's title size and weight. plotly.js 2 has no font weight, so its title is bold by markup. A title
 * too long for the frame wraps between its words, since plotly.js draws one line and cuts it at the
 * frame's edges. A title with markup of its own keeps the lines its author gave it.
 */
function computeTitle(layout: PlotlyLayout, look: ChartLook, pathBar: number): ChartTitle | undefined {
  if (readTitleText(layout).trim() === '') {
    return undefined;
  }
  const authored = readTitleLayout(layout.title);
  const margin = readRecord(layout.margin);
  const text = typeof authored.text === 'string' ? authored.text : '';
  const font = {size: TITLE_SIZE, weight: 'bold', ...readRecord(authored.font)};
  const isWeightless = Number.parseInt(look.version, 10) < FONT_WEIGHT_MAJOR && authored.font === undefined;
  let lines: readonly string[] = [text];
  if (!text.includes('<')) {
    lines = wrapTitle(text, authored, margin, font, look);
  }
  let shown = lines;
  if (isWeightless && !text.includes('<b>')) {
    shown = lines.map(line => `<b>${line}</b>`);
  }
  const size = typeof font.size === 'number' ? font.size : TITLE_SIZE;
  const extraHeight = Math.ceil((lines.length - 1) * size * TITLE_LINE_SPACING);
  return {
    layout: {
      yref: 'paper',
      y: 1,
      yanchor: 'bottom',
      pad: {b: TITLE_BAND - TITLE_SIZE * 1.5 + pathBar + extraHeight},
      ...authored,
      text: shown.join('<br>'),
      font
    },
    extraHeight
  };
}

function readTitleLayout(title: unknown): PlotlyLayout {
  if (typeof title === 'string') {
    return {text: title};
  }
  return readRecord(title);
}

/** A title's words in lines that each fit the width plotly.js gives the title, at its own place. */
function wrapTitle(
  text: string,
  authored: PlotlyLayout,
  margin: PlotlyLayout,
  font: PlotlyLayout,
  look: ChartLook
): readonly string[] {
  const available = computeTitleWidth(authored, margin, look.width) - 2 * TITLE_INSET;
  const family = typeof font.family === 'string' ? font.family : look.font;
  const cssFont = `${String(font.weight)} ${String(font.size)}px ${family}`;
  const words = text.split(/\s+/).filter(word => word !== '');
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last === undefined) {
      lines.push(word);
      continue;
    }
    const joined = `${last} ${word}`;
    if (look.measureText(joined, cssFont) <= available) {
      lines[lines.length - 1] = joined;
    } else {
      lines.push(word);
    }
  }
  return lines;
}

/**
 * The width a title has from where plotly.js places it to the edge it grows toward: the whole frame,
 * or the plot's paper between its margins, from the title's `x` and its anchor.
 */
function computeTitleWidth(title: PlotlyLayout, margin: PlotlyLayout, width: number): number {
  const isPaper = title.xref === 'paper';
  let left = 0;
  let right = width;
  if (isPaper) {
    left = readMargin(margin.l);
    right -= readMargin(margin.r);
  }
  const x = typeof title.x === 'number' ? title.x : 0.5;
  const at = left + x * (right - left);
  switch (computeTitleAnchor(title.xanchor, x)) {
    case 'left':
      return right - at;
    case 'right':
      return at - left;
    case 'center':
      return 2 * Math.min(at - left, right - at);
  }
}

/** The side a title grows from, as plotly.js reads an `auto` anchor from its `x`. */
function computeTitleAnchor(xanchor: unknown, x: number): 'left' | 'right' | 'center' {
  if (xanchor === 'left' || xanchor === 'right' || xanchor === 'center') {
    return xanchor;
  }
  if (x < AUTO_ANCHOR_THIRD) {
    return 'left';
  }
  return x > 1 - AUTO_ANCHOR_THIRD ? 'right' : 'center';
}

function readMargin(side: unknown): number {
  return typeof side === 'number' ? side : DEFAULT_SIDE_MARGIN;
}

/** The band a treemap's or an icicle's breadcrumb bar takes, or none. */
function computePathBar(traces: readonly unknown[]): number {
  return traces.some(trace => PATH_BAR_TRACES[String(readRecord(trace).type)] === true) ? PATH_BAR_BAND : 0;
}

/**
 * Whether the frame moves the figure's legend from beside the chart to under it, which a narrow frame
 * does unless the author placed it.
 */
export function checkMovesLegendUnder(layout: PlotlyLayout, look: ChartLook): boolean {
  return look.isNarrow && !checkIsLegendPlaced(readRecord(readAuthoredLayout(layout).legend));
}

function checkIsLegendPlaced(legend: PlotlyLayout): boolean {
  return legend.orientation !== undefined || legend.x !== undefined || legend.y !== undefined;
}

/** A legend in a row under the chart, from its left edge, unless the author placed it. */
function computeNarrowLegend(legend: PlotlyLayout): PlotlyLayout {
  if (checkIsLegendPlaced(legend)) {
    return legend;
  }
  return {orientation: 'h', x: 0, xanchor: 'left', yref: 'container', y: 0, yanchor: 'bottom', ...legend};
}

function computeFaded(color: string, opacity: number): string {
  const match = RGB_PATTERN.exec(color);
  return match === null ? color : `rgba(${match[1]}, ${match[2]}, ${match[3]}, ${opacity})`;
}

/**
 * A plot's height for its figure's width, in CSS: R's chart's shape, or a squarer one for a 3D scene,
 * which turns.
 */
function computeHeightRule(ratio: number): string {
  return `clamp(${MIN_HEIGHT}px, calc(100cqw * ${ratio}), ${MAX_HEIGHT}px)`;
}

function readTitleText(layout: PlotlyLayout): string {
  const title = checkIsRecord(layout.title) ? layout.title.text : layout.title;
  return typeof title === 'string' ? title : '';
}

function readRecord(value: unknown): PlotlyLayout {
  if (checkIsRecord(value)) {
    return value;
  }
  return {};
}

function checkIsRecord(value: unknown): value is PlotlyLayout {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function computePlotlyScale(): readonly (readonly [number, string])[] {
  return SEQUENTIAL_COLORS.map((color, index) => [index / (SEQUENTIAL_COLORS.length - 1), color] as const);
}

/** @sideEffect Caches template-derived geometry without promoting named template items into the layout. */
export function readAuthoredLayout(layout: PlotlyLayout): PlotlyLayout {
  let authored = AUTHORED_LAYOUTS.get(layout);
  if (authored === undefined) {
    authored = inheritPlotlyOptions(layout, readRecord(readRecord(layout.template).layout));
    AUTHORED_LAYOUTS.set(layout, authored);
  }
  return authored;
}

function inheritPlotlyTemplate(authored: PlotlyLayout, defaults: PlotlyLayout): PlotlyLayout {
  const template = inheritPlotlyOptions(authored, defaults);
  const authoredData = readRecord(authored.data);
  const defaultData = readRecord(defaults.data);
  let data: Record<string, unknown> | undefined;
  for (const [kind, traces] of Object.entries(authoredData)) {
    const inherited = inheritTemplateTraces(traces, defaultData[kind]);
    if (inherited === traces) {
      continue;
    }
    data ??= {...readRecord(template.data)};
    Object.defineProperty(data, kind, {
      value: inherited,
      enumerable: true,
      writable: true,
      configurable: true
    });
  }
  return data === undefined ? template : {...template, data};
}

function inheritTemplateTraces(authored: unknown, defaults: unknown): unknown {
  if (!Array.isArray(authored) || !Array.isArray(defaults)) {
    return authored;
  }
  const fallback = readRecord(defaults[0]);
  let traces: unknown[] | undefined;
  for (let index = 0; index < authored.length; index += 1) {
    const trace: unknown = authored[index];
    if (!checkIsRecord(trace)) {
      continue;
    }
    const inherited = inheritPlotlyOptions(trace, fallback);
    if (inherited !== trace) {
      traces ??= authored.slice();
      traces[index] = inherited;
    }
  }
  return traces ?? authored;
}

function inheritPlotlyOptions(authored: PlotlyLayout, defaults: PlotlyLayout): PlotlyLayout {
  let inherited: Record<string, unknown> | undefined;
  for (const [key, fallback] of Object.entries(defaults)) {
    let value = fallback;
    if (Object.hasOwn(authored, key)) {
      const own = authored[key];
      if (!checkIsRecord(own) || !checkIsRecord(fallback)) {
        continue;
      }
      value = inheritPlotlyOptions(own, fallback);
      if (value === own) {
        continue;
      }
    }
    inherited ??= {...authored};
    Object.defineProperty(inherited, key, {value, enumerable: true, writable: true, configurable: true});
  }
  return inherited ?? authored;
}

function recolorLayoutArray(
  values: readonly unknown[],
  inks: {readonly ink: string; readonly grid: string},
  look: ChartLook
): readonly unknown[] {
  let changed: unknown[] | undefined;
  for (let index = 0; index < values.length; index += 1) {
    const next = computePlotlyLayoutInPage(values[index], inks, look);
    if (next !== values[index]) {
      changed ??= values.slice();
      changed[index] = next;
    }
  }
  return changed ?? values;
}

function recolorLayoutRecord(
  value: PlotlyLayout,
  inks: {readonly ink: string; readonly grid: string},
  look: ChartLook
): PlotlyLayout {
  let changed: Record<string, unknown> = value;
  for (const key in value) {
    if (!checkShouldRecolorKey(value, key)) {
      continue;
    }
    const item = value[key];
    const next = recolorLayoutMember(key, item, inks, look);
    if (next === item) {
      continue;
    }
    if (changed === value) {
      changed = {...value};
    }
    changed[key] = next;
  }
  return changed;
}

function checkShouldRecolorKey(value: PlotlyLayout, key: string): boolean {
  return Object.hasOwn(value, key) && !Object.hasOwn(AUTHORED_PAINT_FIELDS, key);
}

function recolorLayoutMember(
  key: string,
  value: unknown,
  inks: {readonly ink: string; readonly grid: string},
  look: ChartLook
): unknown {
  if (key === 'family' && value === '') {
    return look.font;
  }
  return computePlotlyLayoutInPage(value, inks, look);
}

function computePartName(trace: PlotlyLayout): string | undefined {
  const kind = readPartKind(trace.type);
  if (kind === undefined) {
    return undefined;
  }
  const labels = readTexts(trace.labels);
  if (labels.length === 0) {
    return undefined;
  }
  const parents = readTexts(trace.parents);
  const tops = labels.filter((_, index) => (parents[index] ?? '') === '');
  const named = tops.length > 0 ? tops : labels;
  return `${kind} of ${named.join(', ')}`;
}

function readPartKind(type: unknown): string | undefined {
  if (typeof type !== 'string' || !Object.hasOwn(PART_KINDS, type)) {
    return undefined;
  }
  return PART_KINDS[type];
}

function computeFlowName(trace: PlotlyLayout): string | undefined {
  if (trace.type !== 'sankey') {
    return undefined;
  }
  const nodes = readTexts(readRecord(trace.node).label);
  const link = readRecord(trace.link);
  const from = computeFlowEnds(link.source, nodes);
  const to = computeFlowEnds(link.target, nodes);
  if (from === '' || to === '') {
    return undefined;
  }
  return `Sankey from ${from} to ${to}`;
}

function computeFlowEnds(value: unknown, nodes: readonly string[]): string {
  return [...new Set(readNumbers(value).map(at => nodes[at] ?? ''))].filter(Boolean).join(', ');
}
