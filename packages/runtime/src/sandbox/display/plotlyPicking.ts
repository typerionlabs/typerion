/*
 * A reader's pick on a Plotly chart, made with Plotly's own box select along the picked axes: a range on
 * a number or time axis, or the categories a drag covers. The page holds the pick, and the chart draws
 * the one it sends back as Plotly's own selection, in every subplot whose axes match the first's, as
 * facets' do. On a histogram's axis a range takes whole bins.
 */

import {checkIsSamePick, clampPick, computeBinRange} from '#/lib/chartPick.ts';
import {pickCategory, UNPICKED_OPACITY} from '#/sandbox/display/chartPicking.ts';
import type {ChartPicking} from '#/sandbox/display/chartPicking.ts';
import type {PlotlyElement, PlotlyRelayout} from '#/sandbox/display/plotlyGestures.ts';
import type {PlotlyPointIdentity} from '#/sandbox/display/plotlyPointIdentity.ts';
import type {ChartCategory, ChartPickChannel, ChartPickPart, DisplayPick} from '#/schemas/chartPicks.ts';

/*
 * Types.
 */

/** A drawn axis, as plotly.js keeps it, with what a pick reads of it. */
type PickedAxis = {
  readonly type: string;
  readonly range: readonly [unknown, unknown];
  readonly _categories?: readonly ChartCategory[];
  readonly l2r: (value: number) => unknown;
};

/** What plotly.js says the reader selected: the marks, and the box's ends along each axis. */
type SelectedEvent =
  | {
      readonly points?: readonly {
        readonly x?: unknown;
        readonly y?: unknown;
        readonly curveNumber?: number;
        readonly pointIndex?: number;
        readonly pointNumber?: number;
        readonly pointNumbers?: readonly number[];
        readonly index?: number;
      }[];
      readonly event?: MouseEvent;
      /** The box's ends, by the axis it was drawn on: `x`, or `x2` in a second facet. */
      readonly range?: Readonly<Record<string, readonly [unknown, unknown]>>;
    }
  | undefined;

type LegendEvent = {readonly curveNumber: number};

/** plotly.js's restyle: an update to each trace in `traces`, by its index. */
export type PlotlyRestyle = (
  plot: HTMLElement,
  update: Readonly<Record<string, unknown>>,
  traces?: readonly number[]
) => Promise<unknown>;

export type PlottedElement = PlotlyElement & {
  readonly data: readonly unknown[];
  readonly _fullData?: readonly {
    readonly type?: string;
    readonly xbins?: {readonly start?: unknown; readonly end?: unknown; readonly size?: unknown};
    readonly ybins?: {readonly start?: unknown; readonly end?: unknown; readonly size?: unknown};
  }[];
  readonly on: <Event>(event: string, listener: (event: Event) => void) => void;
  readonly removeListener: <Event>(event: string, listener: (event: Event) => void) => void;
};

/*
 * Constants.
 */

/** A category's band reaches half a step either side of its place on the axis. */
const HALF_BAND = 0.5;

/** The most bins a histogram's edges are listed for, past any chart a reader picks from. */
const MOST_BINS = 10_000;

/*
 * Helpers.
 */

/**
 * Lets the reader pick on a drawn Plotly chart, and draws the picks the page sends.
 * @sideEffect Listens to the plot's selection events, and relays its selection.
 */
export function attachPlotlyPicking(
  plot: PlottedElement,
  {relayout, restyle}: {readonly relayout: PlotlyRelayout; readonly restyle: PlotlyRestyle},
  pick: DisplayPick | Omit<DisplayPick, 'bindingId'>,
  accent: string,
  report: (pick: readonly ChartPickPart[]) => void,
  identity: PlotlyPointIdentity | undefined
): ChartPicking {
  if ((pick.channels.includes('point') || pick.channels.includes('points')) && identity === undefined) {
    throw new Error('A Plotly point selection requires point identity.');
  }
  // The pick the chart last drew or reported, so a pick coming back from the page draws nothing new,
  // and whether the chart is drawing one, whose own selection events are not the reader's.
  const state: {
    shown: readonly ChartPickPart[];
    pending: readonly ChartPickPart[] | undefined;
    isDrawing: boolean;
    isDisposed: boolean;
  } = {
    shown: pick.channels.map((): ChartPickPart => ({kind: 'all'})),
    pending: undefined,
    isDrawing: false,
    isDisposed: false
  };
  const readAxis = (channel: ChartPickChannel): PickedAxis =>
    plot._fullLayout[`${channel}axis`] as PickedAxis;

  const reportPick = (next: readonly ChartPickPart[]): void => {
    if (state.isDisposed || state.isDrawing || checkIsSamePick(next, state.shown)) {
      return;
    }
    state.shown = next;
    report(next);
  };

  /** @sideEffect Draws a pick the page holds as Plotly's own selection. */
  const drawPick = async (next: readonly ChartPickPart[]): Promise<void> => {
    const series = next[pick.channels.indexOf('color')];
    if (series !== undefined) {
      // The series picked stay as drawn, and the rest fade, as a legend's pick reads on every chart.
      await restyle(plot, {opacity: computeSeriesOpacity(plot.data, series)});
    }
    if (state.isDisposed) {
      return;
    }
    const points = next[pick.channels.indexOf('points')] ?? next[pick.channels.indexOf('point')];
    if (points === undefined) {
      await relayout(plot, {
        selections: computeSelections(next, pick.channels, readAxis, accent, readSharedSubplots(plot))
      });
      return;
    }
    // The marks picked, by trace, which plotly.js dims the rest of, or none dimmed for everything.
    await relayout(plot, {selections: []});
    if (state.isDisposed) {
      return;
    }
    if (identity !== undefined) {
      await restyle(plot, {selectedpoints: computeSelectedPoints(points, identity)});
    }
  };

  // Plotly redraws asynchronously. Serialize updates so an older pick cannot overwrite a newer one.
  const drawPending = async (): Promise<void> => {
    if (state.isDrawing || state.isDisposed) {
      return;
    }
    state.isDrawing = true;
    try {
      while (state.pending !== undefined && !state.isDisposed) {
        const next = state.pending;
        state.pending = undefined;
        await drawPick(next);
      }
    } finally {
      state.isDrawing = false;
    }
  };

  const selected = (event: SelectedEvent): void => {
    if (state.isDisposed || pick.channels.includes('point')) {
      return;
    }
    // A click selects nothing, which on a pick of points is the click's own pick rather than a lasso's.
    if (pick.channels.includes('points') && (event?.points ?? []).length === 0) {
      return;
    }
    reportPick(
      clampPick(
        pick.axes,
        pick.channels.map((channel, index) => {
          // A drag takes no series, so the legend and chips keep their current color pick.
          if (channel === 'color') {
            return state.shown[index] ?? {kind: 'all'};
          }
          const part =
            channel === 'points' && identity !== undefined
              ? computePointPart(event, identity)
              : computePart(readAxis(channel), channel, event);
          if (channel === 'x' || channel === 'y') {
            return snapToBins(part, readBins(plot, channel));
          }
          return part;
        })
      )
    );
  };
  const legendClicked = (event: LegendEvent): false | undefined => {
    const next = computeLegendPick(plot.data, pick, state.shown, event);
    if (next === undefined) {
      return undefined;
    }
    if (!state.isDisposed) {
      state.shown = next;
      state.pending = next;
      void drawPending();
      report(next);
    }
    return false;
  };
  const legendDoubleClicked = (event: LegendEvent): false | undefined =>
    computeLegendPick(plot.data, pick, state.shown, event) === undefined ? undefined : false;
  plot.on('plotly_legendclick', legendClicked);
  plot.on('plotly_legenddoubleclick', legendDoubleClicked);
  const paintLegend = (): void => {
    if (state.isDisposed) {
      return;
    }
    const part = state.shown[pick.channels.indexOf('color')];
    if (part !== undefined) {
      dimPlotlyLegend(plot, part);
    }
  };
  plot.on('plotly_afterplot', paintLegend);
  // A click deselects in plotly.js, but on a pick of points a click adds or lets go of one mark, so only
  // a pick along an axis clears with it. Escape and "Show data" clear a pick of points.
  const deselected = (): void => {
    if (!pick.channels.includes('points') && !pick.channels.includes('point')) {
      reportPick(pick.channels.map((): ChartPickPart => ({kind: 'all'})));
    }
  };
  if ('bindingId' in pick) {
    plot.on('plotly_selected', selected);
    plot.on('plotly_deselect', deselected);
  }

  return {
    show: next => {
      if (state.isDisposed || checkIsSamePick(next, state.shown)) {
        return;
      }
      state.shown = next;
      state.pending = next;
      void drawPending();
    },
    dispose: () => {
      state.isDisposed = true;
      state.pending = undefined;
      plot.removeListener('plotly_selected', selected);
      plot.removeListener('plotly_deselect', deselected);
      plot.removeListener('plotly_afterplot', paintLegend);
      plot.removeListener('plotly_legendclick', legendClicked);
      plot.removeListener('plotly_legenddoubleclick', legendDoubleClicked);
    }
  };
}

/** A bound legend toggles the same category as its chip, leaving other picked axes unchanged. */
function computeLegendPick(
  traces: readonly unknown[],
  pick: DisplayPick | Omit<DisplayPick, 'bindingId'>,
  shown: readonly ChartPickPart[],
  event: LegendEvent
): readonly ChartPickPart[] | undefined {
  const index = pick.channels.indexOf('color');
  const axis = pick.axes[index];
  const trace = traces[event.curveNumber];
  if (axis?.kind !== 'category' || typeof trace !== 'object' || trace === null || !('name' in trace)) {
    return undefined;
  }
  const category = axis.categories.find(category => String(category) === String(trace.name));
  if (category === undefined) {
    return undefined;
  }
  const current = shown[index] ?? {kind: 'all'};
  const part = pickCategory(current, category, 'toggle', axis.categories);
  return clampPick(
    pick.axes,
    shown.map((value, at) => (at === index ? part : value))
  );
}

/** @sideEffect Dims native legend groups without changing Plotly's visibility controls. */
function dimPlotlyLegend(plot: HTMLElement, part: ChartPickPart): void {
  const selected = part.kind === 'categories' ? new Set(part.categories.map(String)) : undefined;
  for (const entry of plot.querySelectorAll<SVGElement>('.legend .traces')) {
    const category = entry.querySelector('.legendtext')?.textContent ?? undefined;
    const isPicked = selected === undefined || (category !== undefined && selected.has(category));
    entry.style.opacity = isPicked ? '' : String(UNPICKED_OPACITY);
  }
}

/**
 * The reader's pick along one axis: the box's ends, or the categories of the marks it took. For
 * `points`, the marks themselves, by their trace and their place in it.
 */
function computePart(axis: PickedAxis, channel: ChartPickChannel, event: SelectedEvent): ChartPickPart {
  if (channel === 'points') {
    throw new Error('A Plotly point selection requires point identity.');
  }
  if (channel === 'color' || channel === 'point' || event === undefined) {
    return {kind: 'all'};
  }
  if (axis.type === 'category' || axis.type === 'multicategory') {
    return computeCategoryPart(axis, channel, event);
  }
  return computeRangePart(axis, channel, event);
}

function computePointPart(event: SelectedEvent, identity: PlotlyPointIdentity): ChartPickPart {
  const points = (event?.points ?? []).flatMap(point => {
    if (point.curveNumber === undefined) {
      return [];
    }
    const series = point.curveNumber;
    const indices = point.pointNumbers ?? [point.pointIndex ?? point.pointNumber ?? point.index];
    return indices.flatMap(index => {
      if (index === undefined) {
        return [];
      }
      const flat = identity.toFlat({series, index});
      return flat === undefined ? [] : [flat];
    });
  });
  return points.length === 0 ? {kind: 'all'} : {kind: 'points', points};
}

function computeCategoryPart(
  axis: PickedAxis,
  channel: 'x' | 'y',
  event: NonNullable<SelectedEvent>
): ChartPickPart {
  const taken = new Set((event.points ?? []).map(point => point[channel]));
  const categories = (axis._categories ?? []).filter(category => taken.has(category));
  if (categories.length === 0) {
    return {kind: 'all'};
  }
  return {kind: 'categories', categories};
}

function computeRangePart(
  axis: PickedAxis,
  channel: 'x' | 'y',
  event: NonNullable<SelectedEvent>
): ChartPickPart {
  const drawnOn = Object.keys(event.range ?? {}).find(name => name.replace(/\d+$/, '') === channel);
  const ends = event.range?.[drawnOn ?? ''] ?? computeTakenEnds(event, channel);
  if (ends === undefined) {
    return {kind: 'all'};
  }
  const low = axis.type === 'date' ? readDate(String(ends[0])) : Number(ends[0]);
  const high = axis.type === 'date' ? readDate(String(ends[1])) : Number(ends[1]);
  const range: [number, number] = low <= high ? [low, high] : [high, low];
  return {kind: 'range', range};
}

/** Each trace's opacity for a pick of series: whole for a picked one, or every one when none is picked. */
function computeSeriesOpacity(traces: readonly unknown[], part: ChartPickPart): readonly number[] {
  return traces.map(trace => {
    const name = (trace as {readonly name?: unknown}).name;
    const isPicked =
      part.kind !== 'categories' || part.categories.some(category => String(category) === String(name));
    return isPicked ? 1 : UNPICKED_OPACITY;
  });
}

/** Each trace's picked marks, by their place in it, for plotly.js's `selectedpoints`, or none picked. */
function computeSelectedPoints(
  part: ChartPickPart,
  identity: PlotlyPointIdentity
): readonly (readonly number[] | null)[] {
  if (part.kind !== 'points' && part.kind !== 'point') {
    return Array.from({length: identity.traceCount}, () => null);
  }
  const traces: number[][] = Array.from({length: identity.traceCount}, () => []);
  const points = part.kind === 'point' ? [part.point] : part.points;
  for (const point of points) {
    const native = identity.toNative(point);
    if (native !== undefined) {
      traces[native.series]?.push(native.index);
    }
  }
  return traces;
}

/** A lasso's ends along an axis, from the marks it took, since a lasso has no box. */
function computeTakenEnds(event: SelectedEvent, channel: 'x' | 'y'): readonly [unknown, unknown] | undefined {
  const values = (event?.points ?? []).flatMap(point => {
    const value = point[channel];
    if (typeof value === 'number' || typeof value === 'string') {
      return [value];
    }
    return [];
  });
  if (values.length === 0) {
    return undefined;
  }
  // Dates as plotly.js writes them sort as text.
  const sorted = values.toSorted((first, second) => {
    if (typeof first === 'number' && typeof second === 'number') {
      return first - second;
    }
    return String(first).localeCompare(String(second));
  });
  return [sorted[0], sorted.at(-1)];
}

/**
 * Plotly's selection boxes for a pick: a box over each picked range or category, across the whole plot
 * along an axis picked for everything, in the accent. A pick of everything has none.
 */
function computeSelections(
  pick: readonly ChartPickPart[],
  channels: readonly ChartPickChannel[],
  readAxis: (channel: ChartPickChannel) => PickedAxis,
  accent: string,
  subplots: readonly {readonly xref: string; readonly yref: string}[]
): readonly Readonly<Record<string, unknown>>[] {
  if (
    pick.every((part, index) => part.kind === 'all' || (channels[index] !== 'x' && channels[index] !== 'y'))
  ) {
    return [];
  }
  // Each picked stretch along an axis: one range, one band per category, or the whole axis.
  const stretches = (channel: 'x' | 'y'): readonly (readonly [unknown, unknown])[] => {
    const axis = readAxis(channel);
    const part = pick[channels.indexOf(channel)];
    if (part?.kind === 'range') {
      return [[axis.l2r(part.range[0]), axis.l2r(part.range[1])]];
    }
    if (part?.kind === 'categories') {
      return part.categories.map(category => {
        const place = (axis._categories ?? []).indexOf(category);
        return [place - HALF_BAND, place + HALF_BAND] as const;
      });
    }
    return [axis.range];
  };
  return subplots.flatMap(({xref, yref}) =>
    stretches('x').flatMap(([x0, x1]) =>
      stretches('y').map(([y0, y1]) => ({
        type: 'rect',
        xref,
        yref,
        x0,
        x1,
        y0,
        y1,
        line: {color: accent, width: 1, dash: 'solid'}
      }))
    )
  );
}

/**
 * The subplots a pick draws in: the first, and each whose axes match its own, as facets' do, by the
 * axes' names, `x2` and `y2`.
 */
function readSharedSubplots(plot: PlottedElement): readonly {readonly xref: string; readonly yref: string}[] {
  const layout = plot._fullLayout as Readonly<Record<string, unknown>>;
  const computeIsShared = (name: string, first: string): boolean => {
    const axis = layout[name.replace(/^([xy])/, '$1axis')] as {readonly matches?: unknown} | undefined;
    return name === first || axis?.matches === first;
  };
  const named = Object.keys(plot._fullLayout._plots ?? {}).map(subplot => {
    const [, xref = 'x', yref = 'y'] = /^(x\d*)(y\d*)$/.exec(subplot) ?? [];
    return {xref, yref};
  });
  const shared = named.filter(({xref, yref}) => computeIsShared(xref, 'x') && computeIsShared(yref, 'y'));
  if (shared.length === 0) {
    return [{xref: 'x', yref: 'y'}];
  }
  return shared;
}

/** The edges of a histogram's bins along `channel`, or `undefined` for a chart that draws none there. */
function readBins(plot: PlottedElement, channel: 'x' | 'y'): number[] | undefined {
  const bins = plot._fullData?.find(
    trace => trace.type === 'histogram' && trace[`${channel}bins`] !== undefined
  )?.[`${channel}bins`];
  const start = Number(bins?.start);
  const end = Number(bins?.end);
  const size = Number(bins?.size);
  if (!(size > 0) || !(end > start)) {
    return undefined;
  }
  const count = Math.min(Math.ceil((end - start) / size - 1e-9), MOST_BINS);
  return Array.from({length: count + 1}, (_, at) => start + at * size);
}

/** A range on a binned axis, out to the edges of every bin it touches, as a drag across bars takes them. */
function snapToBins(part: ChartPickPart, edges: number[] | undefined): ChartPickPart {
  if (part.kind !== 'range' || edges === undefined || edges.length < 2) {
    return part;
  }
  const [low, high] = part.range;
  return computeBinRange(
    {edges, closed: 'start'},
    edges.findLast(edge => edge <= low) ?? edges[0] ?? low,
    edges.find(edge => edge >= high) ?? edges.at(-1) ?? high
  );
}

/** Plotly date values are wall-clock values, expressed as UTC milliseconds. */
function readDate(value: string): number {
  const dayLength = 'YYYY-MM-DD'.length;
  if (value.length === dayLength) {
    return Date.parse(`${value}T00:00:00Z`);
  }
  const written = value.replace(/(Z|[+-]\d{2}:?\d{2})$/, '');
  return Date.parse(`${written.replace(' ', 'T')}Z`);
}
