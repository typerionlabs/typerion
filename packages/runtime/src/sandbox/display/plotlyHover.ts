import {computeHoverDecimals, computeHoverName, formatHoverNumber} from '#/sandbox/display/chartHover.ts';
import type {HoverMark} from '#/sandbox/display/chartHover.ts';
import {readDate} from '#/sandbox/display/plotlyModel.ts';
import type {PlottedElement} from '#/sandbox/display/plotlyPicking.ts';

/*
 * Types.
 */

/** A drawn axis, as plotly.js keeps it, with what the details read of it. */
type DrawnAxis = {
  readonly type: string;
  readonly _offset: number;
  readonly _length: number;
  readonly d2c: (value: unknown) => number;
  readonly c2d: (value: number) => unknown;
  readonly c2p: (value: number) => number;
};

/** A geo subplot's axis, which places a longitude and latitude through the map's projection. */
type MapAxis = {readonly _offset: number; readonly c2p: (lonlat: readonly [number, number]) => number};

/** A drawn trace, as plotly.js keeps it once it has typed its data. */
type DrawnTrace = {
  readonly type?: string;
  readonly visible?: boolean | 'legendonly';
  readonly name?: string;
  readonly xaxis?: string;
  readonly yaxis?: string;
  readonly scene?: string;
  readonly x?: readonly unknown[];
  readonly y?: readonly unknown[];
  readonly z?: readonly unknown[];
  readonly _x?: readonly number[];
  readonly _y?: readonly number[];
  readonly customdata?: readonly unknown[];
  readonly orientation?: string;
  readonly labels?: readonly unknown[];
  readonly values?: readonly unknown[];
  readonly locations?: readonly unknown[];
  readonly lon?: readonly unknown[];
  readonly lat?: readonly unknown[];
  /** A pie's hole, as a share of its radius. */
  readonly hole?: number;
  /** The geo subplot a map's trace is drawn in, `geo` or `geo2`. */
  readonly geo?: string;
};

/**
 * A pie's slice, a map's shape or a map's point, as plotly.js computes it: its place in the trace's
 * data, and where it is drawn. A pie's first slice also holds the pie's center and radius.
 */
type DrawnShape = {
  readonly i?: number;
  readonly index?: number;
  readonly hidden?: boolean;
  readonly pxmid?: readonly [number, number];
  readonly cx?: number;
  readonly cy?: number;
  readonly ct?: readonly [number, number];
  readonly lonlat?: readonly [number, number];
};

/**
 * A value a pie's slice or a map's shape says: the trace's
 * attribute, its template field, and its plain name.
 */
type ShapeField = {
  readonly attribute: 'labels' | 'values' | 'locations' | 'z' | 'lon' | 'lat';
  readonly field: string;
  readonly name: string;
};

/**
 * A drawn bar, as plotly.js computes it: its band across its axis of categories, from `p0` to `p1`,
 * and its length along the other, from `s0` to `s1`.
 */
type DrawnBar = {
  readonly i?: number;
  readonly p0?: number;
  readonly p1?: number;
  readonly s0?: number;
  readonly s1?: number;
  readonly x?: number;
  readonly y?: number;
  /** A histogram's bin: its edges, and how many it counts. */
  readonly ph0?: number;
  readonly ph1?: number;
  readonly s?: number;
};

/**
 * What names a figure's values, from the figure as its language wrote it: each trace's hover template,
 * and the layout, whose axes' titles plotly.js's drawn layout fills with a placeholder when unset.
 */
export type PlotlyNaming = {
  readonly templates: readonly unknown[];
  readonly layout: Readonly<Record<string, unknown>>;
};

/**
 * A mark plotly.js says the pointer is over. A treemap's or a sunburst's box also says its label, its
 * parent and its value, a Sankey's node its label and value, and a Sankey's band its ends and value.
 */
export type HoveredPoint = {
  readonly curveNumber: number;
  readonly pointIndex?: number | readonly [number, number];
  /** A slice's index, or a heatmap cell's row and column. */
  readonly pointNumber?: number | readonly [number, number];
  readonly binNumber?: number;
  readonly x?: unknown;
  readonly y?: unknown;
  readonly z?: unknown;
  readonly label?: unknown;
  readonly parent?: unknown;
  readonly value?: unknown;
  readonly source?: {readonly label?: unknown};
  readonly target?: {readonly label?: unknown};
};

/** What plotly.js binds to a treemap's or a sunburst's box: a node of its hierarchy. */
type DrawnPart = {
  readonly value?: number;
  readonly data?: {
    readonly data?: {readonly i?: number; readonly label?: unknown; readonly hasMultipleRoots?: boolean};
  };
  readonly parent?: DrawnPart | null;
};

/** What plotly.js binds to a Sankey's node or band. */
type DrawnFlow = {
  readonly node?: {readonly label?: unknown; readonly value?: unknown};
  readonly link?: {
    readonly source?: {readonly label?: unknown};
    readonly target?: {readonly label?: unknown};
    readonly value?: unknown;
  };
};

type FlatAxes = {readonly x: DrawnAxis; readonly y: DrawnAxis};

/*
 * Constants.
 */

/** The marks the keyboard steps through, as many as "Show data" lists. */
const MOST_MARKS = 10_000;

/** A field in Plotly Express's hover template, `sepal_width=%{x}`, which names a value. */
const TEMPLATE_FIELD = /^(?<name>[^=]+)=%\{(?<field>x|y|z|customdata\[(?<index>\d+)\])(?::[^}]*)?\}$/;

/** The traces whose marks are a pie's slices or a map's shapes or points, with the values each says. */
const SHAPE_FIELDS: Readonly<Record<string, readonly ShapeField[]>> = {
  pie: [
    {attribute: 'labels', field: 'label', name: 'Label'},
    {attribute: 'values', field: 'value', name: 'Value'}
  ],
  choropleth: [
    {attribute: 'locations', field: 'location', name: 'Location'},
    {attribute: 'z', field: 'z', name: 'Value'}
  ],
  scattergeo: [
    {attribute: 'lon', field: 'lon', name: 'Longitude'},
    {attribute: 'lat', field: 'lat', name: 'Latitude'}
  ]
};

/** Each value's name in a hover template, `days=%{value}`, by the field it names. */
const TEMPLATE_NAMED_FIELD = /(?:^|<br>)(?<name>[^=<]+)=%\{(?<field>[a-z]+)(?::[^}]*)?\}/g;

/** How far out a slice's mark sits, as a share of the ring between the pie's hole and its edge. */
const SLICE_DEPTH = 0.6;

/** The trace types that draw a hierarchy as boxes or rings, each a part of the one it lies in. */
const PART_TRACES: Readonly<Record<string, boolean>> = {treemap: true, sunburst: true, icicle: true};

/** A value's name in a hover template, `Days=%{value}`, which Plotly Express writes. */
const VALUE_FIELD = /(?:^|<br>)(?<name>[^=<]+)=%\{value(?::[^}]*)?\}/;

/** A waterfall step's change from the one before, as its details name it. */
const STEP_CHANGE = 'Change';

/** A part's or a flow's value, named so when its figure gives it no other name. */
const VALUE_NAME = 'Value';

/** The columns a part's and a flow's details and "Show data" name, beside its value. */
const NAME_COLUMN = 'Name';
const PART_OF_COLUMN = 'Part of';
const FROM_COLUMN = 'From';
const TO_COLUMN = 'To';

/** How many points along a ring's outline place its middle, for a tap and the keyboard. */
const OUTLINE_SAMPLES = 24;

/** The trace types whose marks lie on a flat plot's axes, which the keyboard steps along. */
const FLAT_TRACES: Readonly<Record<string, boolean>> = {
  scatter: true,
  scattergl: true,
  bar: true,
  histogram: true,
  funnel: true,
  waterfall: true
};

const BAR_TRACES: Readonly<Record<string, boolean>> = {
  bar: true,
  histogram: true,
  waterfall: true,
  funnel: true
};

const DAY_MS = 86_400_000;

/** A day as every chart's details say it, Dec 31, 2025 in `en-US`, in UTC, as plotly.js draws a date. */
const DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC'
};

const MOMENT_OPTIONS: Intl.DateTimeFormatOptions = {...DAY_OPTIONS, hour: 'numeric', minute: '2-digit'};

/** A native graph's columns keep their precision through hover, zoom and selection repaint. */
const precisions = new WeakMap<PlottedElement, Map<readonly unknown[], number>>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/*
 * Helpers.
 */

/**
 * Every mark on the figure's flat plots, where it sits on screen, with its details' lines. A bar also
 * gives its rectangle, so a tap anywhere in it shows its details.
 */
export function readPlotlyMarks(plot: PlottedElement, naming: PlotlyNaming): readonly HoverMark[] {
  const box = plot.getBoundingClientRect();
  const traces = readTraces(plot);
  const parts = traces.some(trace => PART_TRACES[trace.type ?? ''] === true);
  const drawn = (plot as unknown as {readonly calcdata?: readonly (readonly DrawnBar[])[]}).calcdata ?? [];
  const decimals = readPrecisions(plot);
  const result: HoverMark[] = [];
  if (parts) {
    result.push(...readPartMarks(plot, naming).slice(0, MOST_MARKS));
  }
  if (traces.some(trace => trace.type === 'sankey') && result.length < MOST_MARKS) {
    result.push(...readFlowMarks(plot).slice(0, MOST_MARKS - result.length));
  }
  for (const [series, trace] of traces.entries()) {
    if (result.length >= MOST_MARKS) {
      break;
    }
    if (trace.visible === false || trace.visible === 'legendonly') {
      continue;
    }
    if (SHAPE_FIELDS[trace.type ?? ''] !== undefined) {
      const shapes = (drawn[series] ?? []) as unknown as readonly DrawnShape[];
      result.push(
        ...readShapeMarks(plot, trace, series, shapes, naming, decimals).slice(0, MOST_MARKS - result.length)
      );
      continue;
    }
    readFlatMarks(plot, trace, series, drawn[series] ?? [], naming, decimals, box, result);
  }
  return result;
}

/** @sideEffect Appends flat trace marks up to the figure's mark limit. */
function readFlatMarks(
  plot: PlottedElement,
  trace: DrawnTrace,
  series: number,
  bars: readonly DrawnBar[],
  naming: PlotlyNaming,
  decimals: Map<readonly unknown[], number>,
  box: DOMRect,
  result: HoverMark[]
): void {
  const axes = readFlatAxes(plot, trace);
  if (axes === undefined) {
    return;
  }
  const count = computeFlatMarkCount(trace, bars);
  for (let index = 0; index < count && result.length < MOST_MARKS; index++) {
    const mark = readFlatMark(plot, trace, series, bars[index], index, axes, naming, decimals, box);
    if (mark !== undefined) {
      result.push(mark);
    }
  }
}

function readMarkCoordinate(
  trace: DrawnTrace,
  bar: DrawnBar | undefined,
  index: number,
  axis: DrawnAxis,
  field: 'x' | 'y'
): number {
  if (trace.type === 'histogram') {
    return computeHistogramCoordinate(trace, bar, field);
  }
  return readCalculatedCoordinate(trace, bar, field, index) ?? axis.d2c(trace[field]?.[index]);
}

function addBarBounds(
  mark: HoverMark,
  trace: DrawnTrace,
  bar: DrawnBar | undefined,
  axes: FlatAxes,
  box: DOMRect
): HoverMark {
  if (BAR_TRACES[trace.type ?? ''] !== true || !hasBarBounds(bar)) {
    return mark;
  }
  const lying = trace.orientation === 'h';
  const x0 = box.left + axes.x._offset + axes.x.c2p(lying ? bar.s0 : bar.p0);
  const x1 = box.left + axes.x._offset + axes.x.c2p(lying ? bar.s1 : bar.p1);
  const y0 = box.top + axes.y._offset + axes.y.c2p(lying ? bar.p0 : bar.s0);
  const y1 = box.top + axes.y._offset + axes.y.c2p(lying ? bar.p1 : bar.s1);
  return {
    ...mark,
    box: {left: Math.min(x0, x1), top: Math.min(y0, y1), right: Math.max(x0, x1), bottom: Math.max(y0, y1)}
  };
}

function hasBarBounds(
  bar: DrawnBar | undefined
): bar is DrawnBar & Required<Pick<DrawnBar, 'p0' | 'p1' | 's0' | 's1'>> {
  return bar?.p0 !== undefined && bar.p1 !== undefined && bar.s0 !== undefined && bar.s1 !== undefined;
}

/**
 * A mark's details, as every chart's say them: its series when there are several, then each value by
 * the name Plotly Express gave it in its trace's hover template, else by its axis's title.
 */
export function computePlotlyLines(
  plot: PlottedElement,
  point: HoveredPoint,
  naming: PlotlyNaming,
  decimals = readPrecisions(plot)
): readonly string[] {
  const traces = readTraces(plot);
  const trace = traces[point.curveNumber];
  if (trace === undefined) {
    return [];
  }
  const rawIndex = point.pointIndex ?? point.pointNumber ?? point.binNumber ?? 0;
  const index = typeof rawIndex === 'number' ? rawIndex : 0;
  if (PART_TRACES[trace.type ?? ''] === true) {
    return computePartLines(
      point.label,
      point.parent,
      point.value,
      readValueName(naming.templates[point.curveNumber])
    );
  }
  if (trace.type === 'sankey') {
    if (point.source === undefined) {
      return computeFlowLines({node: point});
    }
    return computeFlowLines({link: readLink(trace, point)});
  }
  const shapeFields = SHAPE_FIELDS[trace.type ?? ''];
  if (shapeFields !== undefined) {
    return computeShapeLines(trace, index, shapeFields, naming.templates[point.curveNumber], decimals);
  }
  const names = readTemplateNames(naming.templates[point.curveNumber]);
  const series: string[] = [];
  if (traces.length > 1 && trace.name !== undefined && trace.name !== '') {
    series.push(trace.name);
  }
  if (trace.type === 'histogram') {
    return [...series, ...computeBinLines(plot, trace, index, naming, decimals)];
  }
  if (trace.type === 'waterfall') {
    return [...series, ...computeStepLines(plot, trace, index, naming, decimals)];
  }
  const value = (field: 'x' | 'y' | 'z'): string | undefined =>
    computeFieldLine(plot, trace, point, rawIndex, index, field, naming, names, decimals);
  const custom = trace.customdata?.[index];
  const customLines = (Array.isArray(custom) ? custom : []).flatMap((entry, at) => {
    const name = names.get(`customdata[${at}]`);
    if (name === undefined) {
      return [];
    }
    return [`${computeHoverName(name)}: ${formatPlotlyValue(entry, undefined, undefined)}`];
  });
  return [...series, ...(['x', 'y', 'z'] as const).flatMap(field => value(field) ?? []), ...customLines];
}
type CoordinateField = 'x' | 'y' | 'z';

function readFieldAxis(
  plot: PlottedElement,
  trace: DrawnTrace,
  field: CoordinateField
): DrawnAxis | undefined {
  if (trace.type === 'scatter3d') {
    const scene = plot._fullLayout[trace.scene ?? 'scene'] as Readonly<Record<string, unknown>> | undefined;
    return scene?.[`${field}axis`] as DrawnAxis | undefined;
  }
  const axisName = field === 'x' ? trace.xaxis : trace.yaxis;
  return readAxis(plot, field === 'z' ? 'z' : (axisName ?? field));
}

function readFieldTitle(trace: DrawnTrace, field: CoordinateField, naming: PlotlyNaming): string {
  if (trace.type === 'scatter3d') {
    const scene = naming.layout[trace.scene ?? 'scene'] as Readonly<Record<string, unknown>> | undefined;
    return readTitle(scene?.[`${field}axis`]) ?? computeHoverName(field);
  }
  const axisName = field === 'x' ? trace.xaxis : trace.yaxis;
  const name = field === 'z' ? 'z' : (axisName ?? field);
  return readTitle(naming.layout[name.replace(/^([xyz])/, '$1axis')]) ?? computeHoverName(field);
}

function formatCellValue(
  values: readonly unknown[] | undefined,
  point: HoveredPoint,
  cell: readonly number[],
  field: CoordinateField,
  axis: DrawnAxis | undefined,
  decimals: Map<readonly unknown[], number>
): string {
  const row = field === 'z' ? values?.[cell[0]] : undefined;
  if (Array.isArray(row)) {
    return formatIndexedCell(row, cell[1], point[field], axis, decimals);
  }
  const index = field === 'x' ? cell[1] : cell[0];
  return formatIndexedCell(values, index, point[field], axis, decimals);
}

function computeFieldLine(
  plot: PlottedElement,
  trace: DrawnTrace,
  point: HoveredPoint,
  rawIndex: number | readonly [number, number],
  index: number,
  field: CoordinateField,
  naming: PlotlyNaming,
  names: ReadonlyMap<string, string>,
  decimals: Map<readonly unknown[], number>
): string | undefined {
  const values = trace[field];
  const calculated = readScatterCoordinate(plot, trace, point.curveNumber, field, index);
  if (values === undefined && calculated === undefined && point[field] === undefined) {
    return undefined;
  }
  const axis = readFieldAxis(plot, trace, field);
  const name = computeHoverName(names.get(field) ?? readFieldTitle(trace, field, naming));
  if (Array.isArray(rawIndex)) {
    return `${name}: ${formatCellValue(values, point, rawIndex, field, axis, decimals)}`;
  }
  return `${name}: ${formatCoordinateValue(values, index, calculated, axis, decimals)}`;
}

function formatCoordinateValue(
  values: readonly unknown[] | undefined,
  index: number,
  calculated: number | undefined,
  axis: DrawnAxis | undefined,
  decimals: Map<readonly unknown[], number>
): string {
  const precision = values === undefined ? undefined : readDecimals(values, decimals);
  const entry = values?.[index];
  const value =
    (entry === undefined || entry === null) && calculated !== undefined ? axis?.c2d(calculated) : entry;
  return formatPlotlyValue(value, axis?.type, precision);
}

function readScatterCoordinate(
  plot: PlottedElement,
  trace: DrawnTrace,
  series: number,
  field: CoordinateField,
  index: number
): number | undefined {
  if (field === 'z' || (trace.type !== undefined && trace.type !== 'scatter' && trace.type !== 'scattergl')) {
    return undefined;
  }
  const plotted = plot as unknown as {readonly calcdata?: readonly (readonly DrawnBar[])[]};
  return readCalculatedCoordinate(trace, plotted.calcdata?.[series]?.[index], field, index);
}

/** Reuse each column's precision while building the marks, without copying the column per point. */
function readDecimals(values: readonly unknown[], cache: Map<readonly unknown[], number>): number {
  const cached = cache.get(values);
  if (cached !== undefined) {
    return cached;
  }
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const extrema = min === Infinity ? [] : [min, max];
  const precision = computeHoverDecimals(extrema);
  cache.set(values, precision);
  return precision;
}

function readPrecisions(plot: PlottedElement): Map<readonly unknown[], number> {
  const cached = precisions.get(plot);
  if (cached !== undefined) {
    return cached;
  }
  const columns = new Map<readonly unknown[], number>();
  precisions.set(plot, columns);
  return columns;
}

function readDrawnBars(plot: PlottedElement, trace: DrawnTrace): readonly DrawnBar[] | undefined {
  const plotted = plot as unknown as {readonly calcdata?: readonly (readonly DrawnBar[])[]};
  return plotted.calcdata?.[readTraces(plot).indexOf(trace)];
}

function readAxisTitle(trace: DrawnTrace, naming: PlotlyNaming, field: 'x' | 'y', fallback: string): string {
  const axis = (field === 'x' ? trace.xaxis : trace.yaxis) ?? field;
  return computeHoverName(readTitle(naming.layout[axis.replace(/^([xy])/, '$1axis')]) ?? fallback);
}

/** @sideEffect Caches precision for the drawn bars. */
function readBarDecimals(
  bars: readonly DrawnBar[] | undefined,
  kind: 'level' | 'edges',
  cache: Map<readonly unknown[], number>
): number {
  if (bars === undefined) {
    return computeHoverDecimals([]);
  }
  const cached = cache.get(bars);
  if (cached !== undefined) {
    return cached;
  }
  let min = Infinity;
  let max = -Infinity;
  for (const bar of bars) {
    const first = kind === 'level' ? bar.s1 : (bar.ph0 ?? bar.p0);
    const second = kind === 'level' ? undefined : (bar.ph1 ?? bar.p1);
    min = Math.min(min, finiteOr(first, Infinity), finiteOr(second, Infinity));
    max = Math.max(max, finiteOr(first, -Infinity), finiteOr(second, -Infinity));
  }
  const precision = computeHoverDecimals(min === Infinity ? [] : [min, max]);
  cache.set(bars, precision);
  return precision;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

/**
 * A waterfall step's details: its category, the level it reaches by its axis's title, and its change
 * from the step before, as its bar draws them. A step's own value is its change, so the level is read
 * from where plotly.js drew the bar's end.
 */
function computeStepLines(
  plot: PlottedElement,
  trace: DrawnTrace,
  index: number,
  naming: PlotlyNaming,
  decimals: Map<readonly unknown[], number>
): readonly string[] {
  const steps = readDrawnBars(plot, trace);
  const [category, level] = trace.orientation === 'h' ? (['y', 'x'] as const) : (['x', 'y'] as const);
  const categoryAxis = category === 'x' ? trace.xaxis : trace.yaxis;
  const axisType = readAxis(plot, categoryAxis ?? category)?.type;
  const changes = trace[level];
  return [
    `${readAxisTitle(trace, naming, category, category)}: ${formatPlotlyValue(trace[category]?.[index], axisType, undefined)}`,
    `${readAxisTitle(trace, naming, level, level)}: ${formatPlotlyValue(steps?.[index]?.s1, undefined, readBarDecimals(steps, 'level', decimals))}`,
    `${STEP_CHANGE}: ${formatPlotlyValue(changes?.[index], undefined, changes === undefined ? computeHoverDecimals([]) : readDecimals(changes, decimals))}`
  ];
}

/**
 * A histogram bin's details: its span along the axis it counts, by that axis's title, and its count, by
 * the other's, as Plotly Express names them, `count`.
 */
function computeBinLines(
  plot: PlottedElement,
  trace: DrawnTrace,
  index: number,
  naming: PlotlyNaming,
  decimals: Map<readonly unknown[], number>
): readonly string[] {
  const bins = readDrawnBars(plot, trace);
  const drawn = bins?.[index];
  if (drawn === undefined) {
    return [];
  }
  const [binned, counted] = trace.orientation === 'h' ? (['y', 'x'] as const) : (['x', 'y'] as const);
  const binnedAxis = binned === 'x' ? trace.xaxis : trace.yaxis;
  const axisType = readAxis(plot, binnedAxis ?? binned)?.type;
  const precision = readBarDecimals(bins, 'edges', decimals);
  const span = computeBinSpan(drawn, axisType, precision);
  return [
    `${readAxisTitle(trace, naming, binned, binned)}: ${span}`,
    `${readAxisTitle(trace, naming, counted, 'count')}: ${formatPlotlyValue(drawn.s ?? drawn.s1, undefined, undefined)}`
  ];
}

/**
 * A value as every chart's details say it, in the reader's locale: a day as Dec 31, 2025, a moment with
 * its time, and a number to `decimals` places, its field's, or six.
 */
function formatPlotlyValue(
  value: unknown,
  axisType: string | undefined,
  decimals: number | undefined
): string {
  if (axisType === 'date' && (typeof value === 'string' || typeof value === 'number')) {
    let at = value;
    if (typeof at === 'string') {
      at = readDate(at);
    }
    if (Number.isFinite(at)) {
      return formatPlotlyDate(at);
    }
  }
  if (typeof value === 'number') {
    return formatHoverNumber(value, decimals);
  }
  return String(value);
}

/**
 * A treemap's or a sunburst's boxes, each with its rectangle or the middle of its ring, and its details,
 * leaving out the root plotly.js adds above several roots.
 */
function readPartMarks(plot: PlottedElement, naming: PlotlyNaming): readonly HoverMark[] {
  return [...plot.querySelectorAll<SVGGElement>('g.slice')].flatMap((slice): readonly HoverMark[] => {
    // DOM types omit Plotly's bound hierarchy node.
    const boundSlice = slice as SVGGElement & {readonly __data__?: DrawnPart};
    const part = boundSlice.__data__;
    const label = readVisiblePartLabel(part);
    if (label === undefined) {
      return [];
    }
    const group = slice.closest('g.trace') as
      | (SVGGElement & {
          readonly __data__?: readonly {readonly trace?: {readonly index?: number}}[];
        })
      | null;
    const series = group?.__data__?.[0]?.trace?.index;
    const index = part?.data?.data?.i;
    const lines = computePartLines(
      label,
      readPartParentLabel(part),
      part?.value,
      readValueName(naming.templates[series ?? -1])
    );
    const mark = placePartMark(plot, slice, lines);
    return series === undefined || index === undefined ? [mark] : [{...mark, point: {series, index}}];
  });
}

function placePartMark(plot: PlottedElement, slice: SVGGElement, lines: readonly string[]): HoverMark {
  const path = slice.querySelector('path');
  const rect = (path ?? slice).getBoundingClientRect();
  if (path !== null && plot.querySelector('.sunburstlayer') !== null) {
    return {...findOutlineMiddle(path), lines};
  }
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
    lines,
    box: {left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom}
  };
}

/** A Sankey's nodes, each with its rectangle, and its bands, each at its middle, with their details. */
function readFlowMarks(plot: PlottedElement): readonly HoverMark[] {
  const nodes = [...plot.querySelectorAll<SVGGElement>('.sankey-node')].map((node): HoverMark => {
    const rect = (node.querySelector('rect') ?? node).getBoundingClientRect();
    const flow = (node as unknown as {readonly __data__?: DrawnFlow}).__data__;
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      lines: computeFlowLines({node: flow?.node}),
      box: {left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom}
    };
  });
  const links = [...plot.querySelectorAll<SVGPathElement>('path.sankey-link')].map((link): HoverMark => ({
    ...findPathMiddle(link),
    lines: computeFlowLines({link: (link as unknown as {readonly __data__?: DrawnFlow}).__data__?.link})
  }));
  return [...nodes, ...links];
}

/**
 * A Sankey band's ends and value, by its place in the trace's own arrays, since the band plotly.js
 * says the pointer is over can lack its ends' labels.
 */
function readLink(trace: DrawnTrace, point: HoveredPoint): DrawnFlow['link'] {
  const flows = trace as unknown as {
    readonly node?: {readonly label?: ArrayLike<unknown>};
    readonly link?: {
      readonly source?: ArrayLike<unknown>;
      readonly target?: ArrayLike<unknown>;
      readonly value?: ArrayLike<unknown>;
    };
  };
  const index = readFlowIndex(point);
  const link = flows.link;
  const labels = flows.node?.label;
  return {
    source: readFlowEnd(point.source?.label, labels, link?.source, index),
    target: readFlowEnd(point.target?.label, labels, link?.target, index),
    value: point.value ?? link?.value?.[index]
  };
}

function readFlowIndex(point: HoveredPoint): number {
  const index = point.pointNumber ?? point.pointIndex;
  return typeof index === 'number' ? index : 0;
}

function readFlowLabel(labels: ArrayLike<unknown> | undefined, at: unknown): unknown {
  return typeof at === 'number' ? labels?.[at] : undefined;
}

/** A part's details: its name, the part it lies in when it has one, and its value. */
function computePartLines(
  label: unknown,
  parent: unknown,
  value: unknown,
  valueName: string
): readonly string[] {
  const lines = [`${NAME_COLUMN}: ${formatPlotlyValue(label, undefined, undefined)}`];
  if (parent !== undefined && parent !== null && parent !== '') {
    lines.push(`${PART_OF_COLUMN}: ${formatPlotlyValue(parent, undefined, undefined)}`);
  }
  lines.push(`${valueName}: ${formatPlotlyValue(value, undefined, undefined)}`);
  return lines;
}

/** A Sankey node's details, its name and value, or a band's, its ends and value. */
function computeFlowLines(flow: DrawnFlow): readonly string[] {
  if (flow.link !== undefined) {
    return [
      `${FROM_COLUMN}: ${formatPlotlyValue(flow.link.source?.label, undefined, undefined)}`,
      `${TO_COLUMN}: ${formatPlotlyValue(flow.link.target?.label, undefined, undefined)}`,
      `${VALUE_NAME}: ${formatPlotlyValue(flow.link.value, undefined, undefined)}`
    ];
  }
  return [
    `${NAME_COLUMN}: ${formatPlotlyValue(flow.node?.label, undefined, undefined)}`,
    `${VALUE_NAME}: ${formatPlotlyValue(flow.node?.value, undefined, undefined)}`
  ];
}

/** The name a figure gives its parts' values, `Days` in Plotly Express's template, else `Value`. */
function readValueName(template: unknown): string {
  if (typeof template !== 'string') {
    return VALUE_NAME;
  }
  return computeHoverName(VALUE_FIELD.exec(template)?.groups?.name?.trim() ?? VALUE_NAME);
}

/** A path's middle on screen, halfway along it, as a band's. */
function findPathMiddle(path: SVGPathElement): {readonly x: number; readonly y: number} {
  return toScreen(path, path.getPointAtLength(path.getTotalLength() / 2));
}

/** A ring's middle on screen, the average of points around its outline, which lies inside it. */
function findOutlineMiddle(path: SVGPathElement): {readonly x: number; readonly y: number} {
  const length = path.getTotalLength();
  const points = Array.from({length: OUTLINE_SAMPLES}, (_, index) =>
    path.getPointAtLength((index / OUTLINE_SAMPLES) * length)
  );
  const sum = points.reduce((total, point) => ({x: total.x + point.x, y: total.y + point.y}), {x: 0, y: 0});
  return toScreen(path, new DOMPoint(sum.x / OUTLINE_SAMPLES, sum.y / OUTLINE_SAMPLES));
}

function toScreen(
  element: SVGGraphicsElement,
  point: DOMPointReadOnly
): {readonly x: number; readonly y: number} {
  const matrix = element.getScreenCTM();
  const placed = matrix === null ? point : new DOMPoint(point.x, point.y).matrixTransform(matrix);
  return {x: placed.x, y: placed.y};
}

/** Each value's name in a Plotly Express hover template, by its field, such as `x` or `customdata[0]`. */
function readTemplateNames(template: unknown): ReadonlyMap<string, string> {
  if (typeof template !== 'string') {
    return new Map();
  }
  return new Map(
    template
      .replace('<extra></extra>', '')
      .split('<br>')
      .flatMap(part => {
        const found = TEMPLATE_FIELD.exec(part.trim())?.groups;
        return found?.field === undefined || found.name === undefined
          ? []
          : [[found.field, found.name] as const];
      })
  );
}

/** An axis's title as the layout writes it, a string or `{text}`, or undefined for none. */
function readTitle(axis: unknown): string | undefined {
  const title = (axis as {readonly title?: unknown} | undefined)?.title;
  const text =
    typeof title === 'object' && title !== null ? (title as {readonly text?: unknown}).text : title;
  return typeof text === 'string' && text.trim() !== '' ? text : undefined;
}

/**
 * A pie's slices or a map's shapes or points, each at a point inside it, which a tap, the keyboard and a
 * pick reach it by: partway out along a slice's middle, or at a shape's center or a point, projected.
 */
function readShapeMarks(
  plot: PlottedElement,
  trace: DrawnTrace,
  series: number,
  shapes: readonly DrawnShape[],
  naming: PlotlyNaming,
  decimals: Map<readonly unknown[], number>
): readonly HoverMark[] {
  const box = plot.getBoundingClientRect();
  let place: (shape: DrawnShape) => {readonly x: number; readonly y: number} | undefined;
  if (trace.type === 'pie') {
    place = placeSlice(shapes[0], trace.hole ?? 0);
  } else {
    place = placeOnMap(plot, trace);
  }
  return shapes.slice(0, MOST_MARKS).flatMap((shape): readonly HoverMark[] => {
    const index = shape.i ?? shape.index;
    if (index === undefined || shape.hidden === true) {
      return [];
    }
    const at = place(shape);
    if (at === undefined) {
      return [];
    }
    return [
      {
        x: box.left + at.x,
        y: box.top + at.y,
        lines: computePlotlyLines(plot, {curveNumber: series, pointIndex: index}, naming, decimals),
        point: {series, index}
      }
    ];
  });
}

/** Where a slice's mark sits in the plot, from the pie's center, which its first slice holds. */
function placeSlice(
  pie: DrawnShape | undefined,
  hole: number
): (shape: DrawnShape) => {readonly x: number; readonly y: number} | undefined {
  const depth = hole + (1 - hole) * SLICE_DEPTH;
  return shape =>
    pie?.cx === undefined || pie.cy === undefined || shape.pxmid === undefined
      ? undefined
      : {x: pie.cx + depth * shape.pxmid[0], y: pie.cy + depth * shape.pxmid[1]};
}

/** Where a map's shape or point sits in the plot, through its geo subplot's projection. */
function placeOnMap(
  plot: PlottedElement,
  trace: DrawnTrace
): (shape: DrawnShape) => {readonly x: number; readonly y: number} | undefined {
  const geo = plot._fullLayout[trace.geo ?? 'geo'] as
    | {readonly _subplot?: {readonly xaxis: MapAxis; readonly yaxis: MapAxis}}
    | undefined;
  const subplot = geo?._subplot;
  return shape => {
    const lonlat = shape.ct ?? shape.lonlat;
    if (subplot === undefined || lonlat === undefined || !lonlat.every(Number.isFinite)) {
      return undefined;
    }
    return {
      x: subplot.xaxis._offset + subplot.xaxis.c2p(lonlat),
      y: subplot.yaxis._offset + subplot.yaxis.c2p(lonlat)
    };
  };
}

/**
 * A pie's slice's or a map's shape's details: each value
 * its trace holds for it, named as the figure names it.
 */
function computeShapeLines(
  trace: DrawnTrace,
  index: number,
  fields: readonly ShapeField[],
  template: unknown,
  decimals: Map<readonly unknown[], number>
): readonly string[] {
  const named = new Map<string, string>();
  if (typeof template === 'string') {
    for (const found of template.matchAll(TEMPLATE_NAMED_FIELD)) {
      if (found.groups?.field !== undefined && found.groups.name !== undefined) {
        named.set(found.groups.field, found.groups.name.trim());
      }
    }
  }
  return fields.flatMap(({attribute, field, name}) => {
    const values = trace[attribute] ?? [];
    const value = values[index];
    if (value === undefined || value === null) {
      return [];
    }
    const precision = readDecimals(values, decimals);
    return [`${computeHoverName(named.get(field) ?? name)}: ${sayShapeValue(value, precision)}`];
  });
}

/** A slice's or a shape's value as its details say it: a number to its field's decimals, else as written. */
function sayShapeValue(value: unknown, decimals: number): string {
  if (typeof value === 'number') {
    return formatHoverNumber(value, decimals);
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function readTraces(plot: PlottedElement): readonly DrawnTrace[] {
  return ((plot as unknown as {readonly _fullData?: readonly DrawnTrace[]})._fullData ??
    []) as readonly DrawnTrace[];
}

/** An axis by a trace's name for it, `x` or `x2`, as the layout keys it, `xaxis` or `xaxis2`. */
function readAxis(plot: PlottedElement, name: string): DrawnAxis | undefined {
  return plot._fullLayout[name.replace(/^([xyz])/, '$1axis')] as DrawnAxis | undefined;
}

/** @sideEffect Caches one date formatter per locale and granularity. */
function formatPlotlyDate(at: number): string {
  const locale = navigator.language;
  const period = at % DAY_MS === 0 ? 'day' : 'moment';
  const key = `${locale}:${period}`;
  let formatter = dateFormats.get(key);
  if (formatter === undefined) {
    const options = period === 'day' ? DAY_OPTIONS : MOMENT_OPTIONS;
    formatter = new Intl.DateTimeFormat(locale, options);
    dateFormats.set(key, formatter);
  }
  return formatter.format(at);
}

/** GL traces keep coordinate arrays while SVG traces keep one calculated record per mark. */
function readCalculatedCoordinate(
  trace: DrawnTrace,
  drawn: DrawnBar | undefined,
  field: 'x' | 'y',
  index: number
): number | undefined {
  if (trace.type === 'scattergl') {
    const values = field === 'x' ? trace._x : trace._y;
    return values?.[index];
  }
  return drawn?.[field];
}

function readFlatAxes(plot: PlottedElement, trace: DrawnTrace): FlatAxes | undefined {
  if (FLAT_TRACES[trace.type ?? 'scatter'] !== true) {
    return undefined;
  }
  const x = readAxis(plot, trace.xaxis ?? 'x');
  const y = readAxis(plot, trace.yaxis ?? 'y');
  if (x === undefined || y === undefined) {
    return undefined;
  }
  return {x, y};
}

function computeFlatMarkCount(trace: DrawnTrace, bars: readonly DrawnBar[]): number {
  if (trace.type === 'histogram') {
    return bars.length;
  }
  return trace.x?.length ?? trace.y?.length ?? 0;
}

function readFlatMark(
  plot: PlottedElement,
  trace: DrawnTrace,
  series: number,
  bar: DrawnBar | undefined,
  index: number,
  axes: FlatAxes,
  naming: PlotlyNaming,
  decimals: Map<readonly unknown[], number>,
  box: DOMRect
): HoverMark | undefined {
  const left = axes.x.c2p(readMarkCoordinate(trace, bar, index, axes.x, 'x'));
  const top = axes.y.c2p(readMarkCoordinate(trace, bar, index, axes.y, 'y'));
  if (!Number.isFinite(left) || !Number.isFinite(top)) {
    return undefined;
  }
  const mark: HoverMark = {
    x: box.left + axes.x._offset + left,
    y: box.top + axes.y._offset + top,
    lines: computePlotlyLines(plot, {curveNumber: series, pointIndex: bar?.i ?? index}, naming, decimals),
    point: {series, index: bar?.i ?? index}
  };
  return addBarBounds(mark, trace, bar, axes, box);
}

function computeHistogramCoordinate(trace: DrawnTrace, bar: DrawnBar | undefined, field: 'x' | 'y'): number {
  const middle = ((bar?.p0 ?? 0) + (bar?.p1 ?? 0)) / 2;
  const length = bar?.s1 ?? 0;
  const usesLength = (trace.orientation === 'h') === (field === 'x');
  return usesLength ? length : middle;
}

function formatIndexedCell(
  values: readonly unknown[] | undefined,
  index: number,
  value: unknown,
  axis: DrawnAxis | undefined,
  decimals: Map<readonly unknown[], number>
): string {
  const precision = values === undefined ? undefined : readDecimals(values, decimals);
  return formatPlotlyValue(value ?? values?.[index], axis?.type, precision);
}

function computeBinSpan(drawn: DrawnBar, axisType: string | undefined, precision: number): string {
  return `${formatPlotlyValue(drawn.ph0 ?? drawn.p0, axisType, precision)} to ${formatPlotlyValue(drawn.ph1 ?? drawn.p1, axisType, precision)}`;
}

function readVisiblePartLabel(part: DrawnPart | undefined): unknown {
  const node = part?.data?.data;
  if (node === undefined) {
    return undefined;
  }
  if (node.hasMultipleRoots === true) {
    return undefined;
  }
  return node.label;
}

function readPartParentLabel(part: DrawnPart | undefined): unknown {
  const parent = part?.parent?.data?.data;
  return parent?.hasMultipleRoots === true ? undefined : parent?.label;
}

function readFlowEnd(
  label: unknown,
  labels: ArrayLike<unknown> | undefined,
  indices: ArrayLike<unknown> | undefined,
  index: number
): {readonly label: unknown} {
  return {label: label ?? readFlowLabel(labels, indices?.[index])};
}
