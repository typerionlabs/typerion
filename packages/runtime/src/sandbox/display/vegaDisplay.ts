/*
 * A Vega-Lite figure, drawn by vega-embed in the page's look: its font, colors and theme, a plot that
 * keeps its size as its data moves, a legend under a narrow chart, and hover details by pointer, tap
 * and keyboard.
 */

import {PALETTE} from '@typerionlabs/ui/palette';

import {attachHover, computeHoverName, computeTooltipLines, sortMarks} from '#/sandbox/display/chartHover.ts';
import type {ChartHover} from '#/sandbox/display/chartHover.ts';
import {computeAxesName} from '#/sandbox/display/chartName.ts';
import {attachVegaPicking, findColorField} from '#/sandbox/display/chartPicking.ts';
import type {ChartPicking, VegaPickView} from '#/sandbox/display/chartPicking.ts';
import {attachPointPicking} from '#/sandbox/display/pointPicking.ts';
import {computeRowField, markSpecRows} from '#/sandbox/display/specRows.ts';
import {clipSetDomains} from '#/sandbox/display/vegaClip.ts';
import {holdPlotFrame} from '#/sandbox/display/vegaFrame.ts';
import {HOVER_NUMBER_FORMAT, loadVegaEmbed} from '#/sandbox/display/vegaLibrary.ts';
import type {VegaEmbedOptions, VegaView} from '#/sandbox/display/vegaLibrary.ts';
import {readVegaDecimals, readVegaMarks} from '#/sandbox/display/vegaMarks.ts';
import {withTooltipFields} from '#/sandbox/display/vegaTooltip.ts';
import {attachVegaTouchZoom, followVegaZoom, readVegaZoomSignals} from '#/sandbox/display/vegaZoom.ts';
import type {ZoomableVegaView} from '#/sandbox/display/vegaZoom.ts';
import {computeWheelHint, createGestureHint, GESTURE_HINT_CSS} from '#/sandbox/gestureHint.ts';
import type {ChartPickPart, DisplayPick} from '#/schemas/chartPicks.ts';
import type {FigureValue} from '#/schemas/displays.ts';
import type {FrameTheme} from '#/schemas/messages.ts';
import {CATEGORY_COLORS, CHART_FONT_STACK, SEQUENTIAL_COLORS} from '#/theme.ts';

/*
 * Types.
 */

type Spec = Record<string, unknown>;

type ShownHover = {hover: ChartHover | undefined};

/** How a drawn figure takes the reader's picks: its binding, the pick the page holds, and where each goes. */
export type FigurePicking = {
  readonly binding: DisplayPick;
  readonly readPick: () => readonly ChartPickPart[];
  readonly onPick: (parts: readonly ChartPickPart[]) => void;
  readonly onReady: (show: (parts: readonly ChartPickPart[]) => void) => void;
};

/** A drawing's zoom state and reset belong to the same renderer lifetime. */
export type FigureInteractions = {
  readonly onDrawing: () => void;
  readonly picking: FigurePicking | undefined;
  readonly zoom: {
    readonly onReady: (reset: () => void | Promise<unknown>) => void;
    readonly onZoom: (isZoomed: boolean) => void;
  };
};

/*
 * Constants.
 */

/** Below this width, in CSS pixels, a legend beside a chart would squeeze it, so it goes underneath. */
const NARROW_WIDTH = 520;

/**
 * A legend under a narrow chart, set from the plot's left edge, as a list is, with its labels whole.
 * It takes two columns when they fit the frame, and one when a long label would push them past it.
 */
const NARROW_COLUMNS = [2, 1] as const;

/**
 * The ink of a mark Vega-Lite draws black by default, a text, a rule or a tick, on a dark page: the
 * white the dark chart theme gives its axis labels.
 */
const DARK_INK_COLOR = '#fff';

/** Gridlines and the plot's frame on a dark page recede behind the marks, as the page's borders do. */
const DARK_GRID_COLOR = PALETTE.dark.border;

/** A plain day, as a data cell or an ISO date writes it. */
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const VIEW_KEYS = ['layer', 'hconcat', 'vconcat', 'concat'] as const;

/**
 * Draws the figure in `root`, or nothing once `readIsCurrent` says a newer figure replaced it. Scale-bound
 * intervals leave plain wheel to page scrolling and keep modifier-wheel with Vega.
 * @sideEffect Loads Vega once per frame, replaces `root`'s content, and owns its hover and wheel guard.
 * @throws When the spec isn't a JSON object, or Vega can't load or draw it.
 */
export async function showVegaLite(
  root: HTMLElement,
  display: Extract<FigureValue, {readonly kind: 'vega-lite'}>,
  theme: FrameTheme,
  readIsCurrent: () => boolean,
  {picking, zoom, onDrawing}: FigureInteractions
): Promise<(() => void) | undefined> {
  const spec = parseSpec(display.specJson);
  const embed = await loadVegaEmbed();
  if (!readIsCurrent()) {
    return undefined;
  }
  onDrawing();
  // A mark past an axis's set domain stays inside the plot, as every other library draws it. Each field
  // shows once in the hover details, once its days are on a UTC scale.
  const drawnSpec = prepareVegaSpec(spec, picking);
  const name = computeChartName(spec);
  // On a narrow frame a legend goes under the chart, unless the spec places it, so an author need not
  // plan for a phone.
  const legends = checkIsNarrow() ? NARROW_COLUMNS : [undefined];
  // Vega's tooltip handler outlives no chart, and shows through the hover of the chart it belongs to.
  const shown: ShownHover = {hover: undefined};
  for (const [index, columns] of legends.entries()) {
    root.replaceChildren();
    // A spec without a width of its own fills the figure, the way a view does. Its description is its
    // name for a screen reader, and one without takes its title, as an R or Matplotlib chart does.
    let releaseZoom: (() => void) | undefined;
    const result = await embed(
      root,
      {width: 'container', ...drawnSpec, description: name},
      computeEmbedOptions(theme, columns, (event, value) => showVegaTooltip(shown, () => view, event, value))
    );
    const {view, finalize} = result;
    let isReleased = false;
    const release = (): void => {
      if (isReleased) {
        return;
      }
      isReleased = true;
      shown.hover = undefined;
      releaseZoom?.();
      finalize();
    };
    // A draw a newer one replaced releases its own chart, leaving the newer one's to be released.
    if (!readIsCurrent()) {
      release();
      return undefined;
    }
    if (checkShouldRetryLegend(root, index, legends.length)) {
      release();
      continue;
    }
    try {
      releaseZoom = attachVegaZoom(root, view, spec, zoom, readIsCurrent);
      return attachVegaHover(root, view, name, shown, release, spec, picking, readIsCurrent);
    } catch (error) {
      release();
      throw error;
    }
  }
  return undefined;
}

function prepareVegaSpec(spec: Spec, picking: FigurePicking | undefined): Spec {
  const isPointPick =
    picking?.binding.channels.some(channel => channel === 'point' || channel === 'points') === true;
  const source = isPointPick ? markSpecRows(spec) : spec;
  const zoomSpec = prepareScaleZoom(source, picking === undefined ? 'pan' : 'pick');
  return withTooltipFields(useUtcForDays(clipSetDomains(zoomSpec)));
}

function showVegaTooltip(
  shown: ShownHover,
  readView: () => VegaView,
  event: MouseEvent | null,
  value: unknown
): void {
  const hover = shown.hover;
  if (hover === undefined) {
    return;
  }
  if (event === null) {
    hover.show(undefined);
    return;
  }
  hover.hover(computeTooltipLines(value, readVegaDecimals(readView())), {x: event.clientX, y: event.clientY});
}

/*
 * Helpers.
 */

/** Whether the frame is narrow enough that a chart drawn wide would lay its legend out otherwise. */
export function checkIsNarrow(): boolean {
  return document.documentElement.clientWidth < NARROW_WIDTH;
}

/** An authored description wins over the chart's title, mark and axes. */
function computeChartName(spec: Record<string, unknown>): string {
  if (typeof spec.description === 'string' && spec.description.trim() !== '') {
    return spec.description;
  }
  const title = checkIsRecord(spec.title) ? spec.title.text : spec.title;
  const words = Array.isArray(title) ? title.join(' ') : title;
  const titleText = typeof words === 'string' ? words.trim() : '';
  const detail = describeChartKind(spec);
  return titleText === '' ? detail : `${titleText}. ${detail}`;
}

function describeChartKind(spec: Record<string, unknown>): string {
  const mark = checkIsRecord(spec.mark) ? spec.mark.type : spec.mark;
  const markText = typeof mark === 'string' ? `${mark} chart` : 'Chart';
  const axes = computeAxesName(readEncodingName(spec, 'x'), readEncodingName(spec, 'y'));
  return axes === 'Chart' ? markText : `${markText} ${axes.slice('Chart '.length)}`;
}

/**
 * Plain ISO days keep their calendar day on axes and in explicit tooltips. Vega otherwise formats
 * midnight UTC in the reader's local time, which can show the previous day.
 */
export function useUtcForDays(spec: Record<string, unknown>): Record<string, unknown> {
  return rewriteUtcDays(spec, undefined, undefined) as Spec;
}

/**
 * The spec without `usermeta.embedOptions`, which vega-embed would read over the frame's own options:
 * its renderer, patches, tooltip, and a loader that could post to any host with the reader's cookies.
 * @throws When the text isn't a JSON object, which only a forged display gives.
 */
export function parseSpec(specJson: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(specJson);
  if (!checkIsRecord(parsed)) {
    throw new TypeError('A Vega-Lite figure is a spec object.');
  }
  if (!checkIsRecord(parsed.usermeta)) {
    return parsed;
  }
  const {embedOptions: _embedOptions, ...usermeta} = parsed.usermeta;
  return {...parsed, usermeta};
}

/** Whether a nested authored interval binds scales, with Vega-Lite's legacy `selection` precedence. */
export function checkHasScaleBoundInterval(spec: Record<string, unknown>): boolean {
  const legacy = spec.selection;
  const hasLegacySelection = Boolean(legacy);
  const hasBoundScales = hasLegacySelection
    ? checkIsRecord(legacy) &&
      Object.values(legacy).some(
        selection => checkIsRecord(selection) && selection.type === 'interval' && selection.bind === 'scales'
      )
    : Array.isArray(spec.params) &&
      spec.params.some(
        param =>
          checkIsRecord(param) &&
          param.bind === 'scales' &&
          (param.select === 'interval' || (checkIsRecord(param.select) && param.select.type === 'interval'))
      );
  if (hasBoundScales) {
    return true;
  }
  for (const key of VIEW_KEYS) {
    const views = spec[key];
    if (Array.isArray(views) && views.some(view => checkIsRecord(view) && checkHasScaleBoundInterval(view))) {
      return true;
    }
  }
  return checkIsRecord(spec.spec) && checkHasScaleBoundInterval(spec.spec);
}

function isTemporalEntry(entry: unknown): entry is Record<string, unknown> {
  return (
    checkIsRecord(entry) &&
    entry.type === 'temporal' &&
    (entry.timeUnit === undefined || typeof entry.timeUnit === 'string' || checkIsRecord(entry.timeUnit))
  );
}

function toUtcDayUnit(unit: unknown): unknown {
  if (typeof unit === 'string') {
    return unit.startsWith('utc') ? unit : `utc${unit}`;
  }
  return checkIsRecord(unit) ? {...unit, utc: true} : 'utcyearmonthdate';
}

function rewriteUtcDays(
  node: unknown,
  inheritedRows: readonly unknown[] | undefined,
  inheritedDatasets: unknown
): unknown {
  if (!checkIsRecord(node)) {
    return node;
  }
  const datasets = node.datasets ?? inheritedDatasets;
  const rows = Object.hasOwn(node, 'data') ? readSpecRows(node, datasets) : inheritedRows;
  const views: Spec = Object.fromEntries(
    VIEW_KEYS.flatMap(key =>
      Array.isArray(node[key]) ? [[key, node[key].map(view => rewriteUtcDays(view, rows, datasets))]] : []
    )
  );
  if (checkIsRecord(node.spec)) {
    views.spec = rewriteUtcDays(node.spec, rows, datasets);
  }
  if (!checkIsRecord(node.encoding)) {
    return {...node, ...views};
  }
  const encoding = Object.fromEntries(
    Object.entries(node.encoding).map(([channel, entry]) => [
      channel,
      rewriteDayEncoding(entry, channel, rows)
    ])
  );
  return {...node, encoding, ...views};
}

function rewriteDayEncoding(entry: unknown, channel: string, rows: readonly unknown[] | undefined): unknown {
  if (Array.isArray(entry)) {
    return entry.map(field => rewriteDayEncoding(field, channel, rows));
  }
  if (!isTemporalEntry(entry) || !checkHoldsDays(entry.field, rows)) {
    return entry;
  }
  if (channel === 'tooltip' || channel === 'text') {
    return {...entry, timeUnit: toUtcDayUnit(entry.timeUnit)};
  }
  const day = entry.timeUnit === undefined ? entry : {...entry, timeUnit: toUtcDayUnit(entry.timeUnit)};
  return checkIsRecord(entry.scale) && entry.scale.type !== undefined
    ? day
    : {...day, scale: {...readRecord(entry.scale), type: 'utc'}};
}

function checkHoldsDays(field: unknown, rows: readonly unknown[] | undefined): boolean {
  if (typeof field !== 'string' || rows === undefined) {
    return false;
  }
  let hasDay = false;
  for (const row of rows) {
    const value: unknown = checkIsRecord(row) ? row[field] : undefined;
    if (value === null || value === undefined) {
      continue;
    }
    if (typeof value !== 'string' || !DAY_PATTERN.test(value)) {
      return false;
    }
    hasDay = true;
  }
  return hasDay;
}

/** Only a mouse pans natively. Plain drags on pickable charts remain available for brushing. */
function prepareScaleZoom(spec: Spec, drag: 'pan' | 'pick'): Spec {
  const modifier = drag === 'pick' ? ' && (event.ctrlKey || event.metaKey)' : '';
  const translate = `[pointerdown[event.pointerType === 'mouse'${modifier}], window:pointerup] > window:pointermove!`;
  const rewrite = (node: Spec): Spec => {
    const legacy = node.selection;
    const next: Spec = {...node};
    if (checkIsRecord(legacy)) {
      next.selection = Object.fromEntries(
        Object.entries(legacy).map(([name, value]) => {
          if (checkIsRecord(value) && value.type === 'interval' && value.bind === 'scales') {
            return [name, {...value, translate}];
          }
          return [name, value];
        })
      );
    } else if (!legacy && Array.isArray(node.params)) {
      next.params = node.params.map(param => {
        if (!checkIsRecord(param) || param.bind !== 'scales') {
          return param;
        }
        const select = readSelect();
        function readSelect(): Record<string, unknown> {
          if (checkIsRecord(param.select)) {
            return param.select;
          }
          return {type: param.select};
        }
        if (select.type !== 'interval') {
          return param;
        }
        return {...param, select: {...select, translate}};
      });
    }
    for (const key of VIEW_KEYS) {
      const views = node[key];
      if (Array.isArray(views)) {
        next[key] = views.map(view => {
          if (checkIsRecord(view)) {
            return rewrite(view);
          }
          return view;
        });
      }
    }
    if (checkIsRecord(node.spec)) {
      next.spec = rewrite(node.spec);
    }
    return next;
  };
  return rewrite(spec);
}

/** @sideEffect Attaches the native chart's hover and releases the chart even if hover disposal fails. */
function attachVegaHover(
  root: HTMLElement,
  view: VegaView,
  name: string,
  shown: ShownHover,
  release: () => void,
  spec: Spec,
  picking: FigurePicking | undefined,
  readIsCurrent: () => boolean
): () => void {
  const isPointPick =
    picking?.binding.channels.some(channel => channel === 'point' || channel === 'points') === true;
  const rowField = readRowField();
  function readRowField(): string | undefined {
    if (isPointPick) {
      return computeRowField(spec);
    }
    return undefined;
  }
  const readMarks = () => {
    const svg = root.querySelector('svg');
    const transform = svg?.getScreenCTM() ?? undefined;
    return sortMarks(readVegaMarks(view, (svg ?? root).getBoundingClientRect(), rowField, transform));
  };
  let hover: ChartHover;
  try {
    hover = attachHover(root, readMarks, 'library', name);
  } catch (error) {
    release();
    throw error;
  }
  shown.hover = hover;
  try {
    if (picking === undefined) {
      return () => {
        try {
          hover.dispose();
        } finally {
          release();
        }
      };
    }
    const lifetime = {active: true};
    const channel = picking.binding.channels[0];
    const report = (parts: readonly ChartPickPart[]): void => {
      if (lifetime.active && readIsCurrent()) {
        picking.onPick(parts);
      }
    };
    const createController = (): ChartPicking => {
      if (channel === 'point' || channel === 'points') {
        const mode = channel === 'point' ? 'one' : 'many';
        return attachPointPicking(root, readMarks, hover, report, mode, picking.binding.axes);
      }
      return attachVegaPicking(
        root,
        view as VegaPickView,
        picking.binding,
        findColorField(spec),
        report,
        hover.readStepped
      );
    };
    const controller = createController();
    try {
      controller.show(picking.readPick());
      picking.onReady(parts => {
        if (lifetime.active && readIsCurrent()) {
          controller.show(parts);
        }
      });
    } catch (error) {
      lifetime.active = false;
      controller.dispose();
      throw error;
    }
    return () => {
      lifetime.active = false;
      try {
        controller.dispose();
      } finally {
        try {
          hover.dispose();
        } finally {
          release();
        }
      }
    };
  } catch (error) {
    hover.dispose();
    release();
    throw error;
  }
}

/** @sideEffect Owns the scale signals, cooperative gestures and their current-draw cleanup. */
function attachVegaZoom(
  root: HTMLElement,
  view: VegaView,
  spec: Spec,
  zoom: FigureInteractions['zoom'],
  readIsCurrent: () => boolean
): (() => void) | undefined {
  if (!checkHasScaleBoundInterval(spec)) {
    return undefined;
  }
  const signals = readVegaZoomSignals(spec);
  const followed =
    signals === undefined
      ? undefined
      : followVegaZoom(view as VegaView & ZoomableVegaView, signals, zoom.onZoom);
  const style = root.ownerDocument.createElement('style');
  style.textContent = `${GESTURE_HINT_CSS}\n[data-display] { touch-action: pan-x pan-y; }`;
  root.ownerDocument.head.append(style);
  const showHint = createGestureHint(root);
  const stopWheel = attachCooperativeWheel(root, readIsCurrent, showHint);
  const stopTouch =
    signals === undefined
      ? undefined
      : attachVegaTouchZoom(root, view as VegaView & VegaPickView & ZoomableVegaView, signals, showHint);
  if (followed !== undefined) {
    zoom.onReady(followed.reset);
    // Ahead of the hover details' keys, which step through the marks with the plain arrows.
    root.addEventListener('keydown', followed.handleKey, {capture: true});
  }
  return () => {
    if (followed !== undefined) {
      root.removeEventListener('keydown', followed.handleKey, {capture: true});
      followed.release();
    }
    stopWheel();
    stopTouch?.();
    style.remove();
  };
}

/** @sideEffect Keeps plain wheel away from Vega's consuming handlers without cancelling scrolling. */
function attachCooperativeWheel(
  root: HTMLElement,
  readIsCurrent: () => boolean,
  showHint: (text: string) => void
): () => void {
  const onWheel = (event: WheelEvent): void => {
    if (readIsCurrent() && !event.ctrlKey && !event.metaKey) {
      event.stopPropagation();
      showHint(computeWheelHint('chart'));
    }
  };
  root.addEventListener('wheel', onWheel, {capture: true, passive: true});
  return () => root.removeEventListener('wheel', onWheel, {capture: true});
}

function computeEmbedOptions(
  theme: FrameTheme,
  legendColumns: number | undefined,
  onTooltip: (event: MouseEvent | null, value: unknown) => void
): VegaEmbedOptions {
  const base: VegaEmbedOptions = {
    ast: true,
    actions: false,
    renderer: 'svg',
    // The plot keeps its size as its data moves, and a mark at its edge draws whole.
    patch: holdPlotFrame,
    // The page's own details, in its look, by pointer, tap and keyboard, rather than vega-tooltip's.
    tooltip: (_handler, event, _item, value) => onTooltip(event, value),
    config: computeConfig(theme, legendColumns)
  };
  return theme === 'dark' ? {...base, theme: 'dark'} : base;
}

function computeConfig(theme: FrameTheme, legendColumns: number | undefined): Spec {
  const config: Spec = {
    background: 'transparent',
    // Vega measures each word in its font to lay the chart out, so it is the chart font, loaded.
    font: CHART_FONT_STACK,
    // Every mark has details to show, its encoded fields where the spec names none.
    mark: {tooltip: {content: 'encoding'}},
    // Tooltips carry numbers as numbers, which the hover rounds. Axes and legends keep Vega's.
    customFormatTypes: true,
    tooltipFormat: {numberFormatType: HOVER_NUMBER_FORMAT},
    // A category axis draws over the bars, so its line stays whole where each bar starts.
    axisBand: {zindex: 1},
    // A category axis's labels read level, as words do. Where they would collide, every other one drops
    // until they fit, and a mark's hover still names it. An author's own angle or overlap wins.
    axisXDiscrete: {labelAngle: 0, labelOverlap: true},
    // The page's chart colors, as every other library draws in, and one sequential scale for any
    // continuous fill.
    range: {category: CATEGORY_COLORS, heatmap: SEQUENTIAL_COLORS, ramp: SEQUENTIAL_COLORS}
  };
  const themed = theme === 'dark' ? {...config, ...computeDarkConfig()} : config;
  return legendColumns === undefined ? themed : {...themed, legend: computeNarrowLegend(legendColumns)};
}

/**
 * The dark theme lightens guides but not the marks Vega-Lite inks black, a text, a rule or a tick, and
 * its mid-grey gridlines and frame outweigh the marks. An author's own color still wins.
 */
function computeDarkConfig(): Spec {
  return {
    text: {color: DARK_INK_COLOR},
    rule: {color: DARK_INK_COLOR},
    tick: {color: DARK_INK_COLOR},
    axis: {gridColor: DARK_GRID_COLOR},
    view: {stroke: DARK_GRID_COLOR}
  };
}

function computeNarrowLegend(columns: number): Spec {
  return {
    orient: 'bottom',
    direction: 'horizontal',
    columns,
    // No limit, so a label is never cut. A label too long for two columns gets one instead.
    labelLimit: 0,
    layout: {bottom: {anchor: 'start'}}
  };
}

/**
 * Whether another layout can recover a legend clipped past the chart's right edge.
 * @sideEffect Reads the legend and chart bounds only while another attempt remains.
 */
function checkShouldRetryLegend(root: HTMLElement, attempt: number, attemptCount: number): boolean {
  if (attempt >= attemptCount - 1) {
    return false;
  }
  const legend = root.querySelector('.role-legend');
  const chart = legend?.closest('svg');
  if (legend === null || chart === null || chart === undefined) {
    return false;
  }
  return legend.getBoundingClientRect().right > chart.getBoundingClientRect().right;
}

/** The rows the spec draws from: its own values, or the dataset its data names. */
function readSpecRows(spec: Spec, datasets: unknown = spec.datasets): readonly unknown[] | undefined {
  const data = readRecord(spec.data);
  const rows = data.values ?? (typeof data.name === 'string' ? readRecord(datasets)[data.name] : undefined);
  return Array.isArray(rows) ? rows : undefined;
}

/** A channel's name as its axis titles it, or its field, at the top or in the first layer with one. */
function readEncodingName(spec: Spec, channel: 'x' | 'y'): string | undefined {
  const encoding = checkIsRecord(spec.encoding) ? spec.encoding[channel] : undefined;
  if (checkIsRecord(encoding)) {
    // An untitled field is named as its hover details name it: `average_high` as "Average high".
    if (encoding.title === undefined) {
      return typeof encoding.field === 'string' ? computeHoverName(encoding.field) : undefined;
    }
    return typeof encoding.title === 'string' ? encoding.title : undefined;
  }
  const layers = Array.isArray(spec.layer) ? spec.layer.filter(checkIsRecord) : [];
  return layers.map(layer => readEncodingName(layer, channel)).find(name => name !== undefined);
}

function readRecord(value: unknown): Spec {
  return checkIsRecord(value) ? value : {};
}

function checkIsRecord(value: unknown): value is Spec {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
