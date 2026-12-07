import {PALETTE} from '@typerionlabs/ui/palette';
import * as v from 'valibot';

import {attachHover, sortMarks} from '#/sandbox/display/chartHover.ts';
import type {ChartHover, HoverMark} from '#/sandbox/display/chartHover.ts';
import type {ChartPicking} from '#/sandbox/display/chartPicking.ts';
import {attachPlotlyGestures} from '#/sandbox/display/plotlyGestures.ts';
import {computePlotlyLines, readPlotlyMarks} from '#/sandbox/display/plotlyHover.ts';
import type {HoveredPoint} from '#/sandbox/display/plotlyHover.ts';
import {loadPlotly} from '#/sandbox/display/plotlyLibrary.ts';
import type {PlotlyLibrary} from '#/sandbox/display/plotlyLibrary.ts';
import {
  checkMovesLegendUnder,
  computePlotlyLayoutInPage,
  computePlotlyLayout,
  computePlotlyName,
  computePlotlyTitle,
  computePlotShape,
  computeRemovedModeBarButtons,
  computeWidePlotlyLayout,
  PLOTLY_CSS,
  setPlotGrowth,
  readAuthoredLayout
} from '#/sandbox/display/plotlyModel.ts';
import type {ChartLook, PlotlyLayout} from '#/sandbox/display/plotlyModel.ts';
import {attachPlotlyPicking} from '#/sandbox/display/plotlyPicking.ts';
import type {PlottedElement} from '#/sandbox/display/plotlyPicking.ts';
import {createPlotlyPointIdentity} from '#/sandbox/display/plotlyPointIdentity.ts';
import type {PlotlyPointIdentity} from '#/sandbox/display/plotlyPointIdentity.ts';
import {followPlotlyZoom} from '#/sandbox/display/plotlyZoom.ts';
import {attachPointPicking} from '#/sandbox/display/pointPicking.ts';
import {checkIsNarrow} from '#/sandbox/display/vegaDisplay.ts';
import type {FigureInteractions, FigurePicking} from '#/sandbox/display/vegaDisplay.ts';
import {createGestureHint, GESTURE_HINT_CSS} from '#/sandbox/gestureHint.ts';
import type {FigureValue} from '#/schemas/displays.ts';
import type {FrameTheme} from '#/schemas/messages.ts';

/*
 * Types.
 */

export type PlotlyDrawing = {
  readonly release: () => void;
  readonly checkIsTitleRewrapped: () => boolean;
};

type PlotlyFigure = Extract<FigureValue, {readonly kind: 'plotly'}>;
type HoverEvent = {
  readonly points?: readonly HoveredPoint[];
  readonly event?: MouseEvent;
};

/*
 * Constants.
 */

const COARSE_POINTER_QUERY = '(pointer: coarse)';
const STYLE_ATTRIBUTE = 'data-plotly-style';

/*
 * Schemas.
 */

const figureRecordSchema = v.pipe(
  v.unknown(),
  v.check(checkIsFigureRecord),
  v.record(v.string(), v.unknown())
);

const figureSchema = v.object({
  data: v.array(figureRecordSchema),
  layout: v.optional(figureRecordSchema, {})
});

/*
 * Script.
 */

let measuring: CanvasRenderingContext2D | undefined;

/**
 * A native figure keeps its authored data and uses the page's shared details and gestures.
 * @sideEffect Loads its pinned library, draws one owned graph and attaches its listeners.
 */
export async function showPlotly(
  root: HTMLElement,
  display: Extract<FigureValue, {readonly kind: 'plotly'}>,
  theme: FrameTheme,
  readIsCurrent: () => boolean,
  {picking, zoom, onDrawing}: FigureInteractions
): Promise<PlotlyDrawing | undefined> {
  const figure = parseFigure(display.figureJson);
  const channels = picking?.binding.channels ?? [];
  const identity =
    channels.includes('point') || channels.includes('points')
      ? createPlotlyPointIdentity(figure.data)
      : undefined;
  if (identity !== undefined && display.data !== undefined && identity.rowCount !== display.data.rowCount) {
    throw new Error('The Plotly point source does not match the backing row count.');
  }
  const plotly = await loadPlotly(figure.data, display.plotlyVersion);
  if (!readIsCurrent()) {
    return undefined;
  }
  onDrawing();
  addPlotlyStyle(root.ownerDocument);
  const look = readLook(root, display, theme);
  let layout: PlotlyLayout = figure.layout;
  if (display.inkColors !== undefined) {
    layout = computePlotlyLayoutInPage(layout, display.inkColors, look);
  }
  const name = computePlotlyName(layout, display.alt, figure.data);
  const holder = document.createElement('div');
  holder.dataset.plotlyFigure = '';
  holder.dataset.layingOut = '';
  const plot = document.createElement('div');
  plot.setAttribute('role', 'graphics-document');
  plot.setAttribute('aria-roledescription', 'visualization');
  plot.setAttribute('aria-label', name);
  plot.dataset.plotShape = computePlotShape(layout);
  holder.append(plot);
  const showHint = createGestureHint(holder);
  root.replaceChildren(holder);
  const templates = figure.data.map(trace => trace.hovertemplate);
  const traces = figure.data.map(trace => {
    const {hovertemplate: _template, ...shown} = trace;
    return {...shown, hoverinfo: 'none'};
  });
  const config = {
    displaylogo: false,
    modeBarButtonsToRemove: computeRemovedModeBarButtons(picking?.binding.channels),
    responsive: true,
    scrollZoom: false
  };
  const disposers: (() => void)[] = [() => plotly.purge(plot)];
  let isReleased = false;
  const release = (): void => {
    if (isReleased) {
      return;
    }
    isReleased = true;
    try {
      releasePlotlyListeners(disposers);
    } finally {
      holder.remove();
    }
  };
  try {
    const drawnTitle = computePlotlyTitle(layout, look)?.text;
    const drawn = await drawWithRoom(plotly, holder, plot, traces, layout, look, config, readIsCurrent);
    if (!readIsCurrent()) {
      release();
      return undefined;
    }
    delete holder.dataset.layingOut;
    const naming = {templates, layout: readAuthoredLayout(layout)};
    const readMarks = () =>
      sortMarks(readPlotlyMarks(drawn, naming).map(mark => flattenMark(mark, identity)));
    const hover = attachHover(root, readMarks, 'library', name);
    disposers.push(() => hover.dispose());
    const listeners = new AbortController();
    disposers.push(() => listeners.abort());
    const press = {isFinger: false};
    root.addEventListener(
      'pointerdown',
      event => {
        press.isFinger = event.pointerType !== 'mouse';
      },
      {capture: true, signal: listeners.signal}
    );
    const onHover = (event: HoverEvent | undefined): void => {
      const point = event?.points?.[0];
      const at = event?.event;
      if (!isReleased && point !== undefined && at !== undefined) {
        hover.hover(computePlotlyLines(drawn, point, naming), {x: at.clientX, y: at.clientY});
      }
    };
    const onUnhover = (): void => {
      if (!isReleased && !press.isFinger) {
        hover.hover(undefined);
      }
    };
    drawn.on('plotly_hover', onHover);
    disposers.push(() => drawn.removeListener('plotly_hover', onHover));
    drawn.on('plotly_unhover', onUnhover);
    disposers.push(() => drawn.removeListener('plotly_unhover', onUnhover));
    if (picking !== undefined) {
      const controllers: ChartPicking[] = [];
      const native = attachPlotlyPicking(
        drawn,
        plotly,
        picking.binding,
        look.accent,
        picking.onPick,
        identity
      );
      controllers.push(native);
      disposers.push(() => native.dispose());
      const points = attachPointSelection(root, readMarks, hover, picking);
      if (points !== undefined) {
        controllers.push(points);
        disposers.push(() => points.dispose());
      } else if ('bindingId' in picking.binding) {
        root.addEventListener(
          'keydown',
          event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              picking.onPick(picking.binding.channels.map(() => ({kind: 'all'})));
            }
          },
          {signal: listeners.signal}
        );
      }
      picking.onReady(parts => {
        if (isReleased) {
          return;
        }
        for (const controller of controllers) {
          controller.show(parts);
        }
      });
    }
    if (checkIsZoomable(drawn._fullLayout)) {
      plot.dataset.gestures = '';
      const followed = followPlotlyZoom(drawn, plotly.relayout, zoom.onZoom);
      disposers.push(followed.release);
      zoom.onReady(followed.reset);
      const brush = computeBrush(picking, layout);
      disposers.push(attachPlotlyGestures(drawn, plotly.relayout, brush, showHint));
    }
    return {
      release,
      checkIsTitleRewrapped: () => {
        if (drawnTitle === undefined) {
          return false;
        }
        return computePlotlyTitle(layout, readLook(root, display, theme))?.text !== drawnTitle;
      }
    };
  } catch (error) {
    release();
    throw error;
  }
}

/*
 * Helpers.
 */

/** @sideEffect Releases every graph resource even if one teardown fails. */
function releasePlotlyListeners(disposers: (() => void)[]): void {
  let failure: {readonly error: unknown} | undefined;
  for (let index = disposers.length - 1; index >= 0; index -= 1) {
    try {
      disposers[index]?.();
    } catch (error) {
      failure ??= {error};
    }
  }
  disposers.length = 0;
  if (failure !== undefined) {
    throw failure.error;
  }
}

function flattenMark(mark: HoverMark, identity: PlotlyPointIdentity | undefined): HoverMark {
  if (identity === undefined || mark.point === undefined) {
    return mark;
  }
  const point = identity.toFlat(mark.point);
  if (point === undefined) {
    const {point: _point, ...unpickable} = mark;
    return unpickable;
  }
  return {...mark, point};
}

/** @sideEffect Attaches mark gestures when the authored pick selects points. */
function attachPointSelection(
  root: HTMLElement,
  readMarks: () => readonly HoverMark[],
  hover: ChartHover,
  picking: FigurePicking
): ChartPicking | undefined {
  const channels = picking.binding.channels;
  if (!('bindingId' in picking.binding) || (!channels.includes('point') && !channels.includes('points'))) {
    return undefined;
  }
  const mode = channels.includes('points') ? 'many' : 'one';
  return attachPointPicking(root, readMarks, hover, picking.onPick, mode, picking.binding.axes);
}

function parseFigure(figureJson: string): v.InferOutput<typeof figureSchema> {
  const raw: unknown = JSON.parse(figureJson);
  const parsed = v.safeParse(figureSchema, raw);
  if (!parsed.success) {
    throw new TypeError('A Plotly figure needs an array of traces and an object layout.');
  }
  return parsed.output;
}

function checkIsFigureRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @sideEffect Adds Plotly's frame styles once to the owning document. */
function addPlotlyStyle(owner: Document): void {
  const installed = owner.querySelector(`style[${STYLE_ATTRIBUTE}]`);
  if (installed !== null) {
    return;
  }
  const style = owner.createElement('style');
  style.setAttribute(STYLE_ATTRIBUTE, '');
  style.textContent = `${PLOTLY_CSS}\n${GESTURE_HINT_CSS}`;
  owner.head.append(style);
}

function readLook(root: HTMLElement, display: PlotlyFigure, theme: FrameTheme): ChartLook {
  const style = getComputedStyle(root);
  const colors = PALETTE[theme];
  const channels = display.pick?.channels.filter(channel => channel !== 'color');
  let pickChannels = channels;
  if (channels === undefined || channels.length === 0 || channels.includes('point')) {
    pickChannels = undefined;
  }
  return {
    font: style.fontFamily,
    ink: style.color,
    grid: colors.border,
    isNarrow: checkIsNarrow(),
    version: display.plotlyVersion,
    isCoarse: matchMedia(COARSE_POINTER_QUERY).matches,
    pickChannels,
    accent: colors.accent,
    width: root.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight),
    measureText
  };
}

/** @sideEffect Measures text using the owning frame's canvas. */
function measureText(text: string, font: string): number {
  if (measuring === undefined) {
    const context = document.createElement('canvas').getContext('2d');
    if (context === null) {
      throw new Error('A Plotly title needs a canvas text context.');
    }
    measuring = context;
  }
  measuring.font = font;
  return measuring.measureText(text).width;
}

/**
 * Real native layout measures title, legend and tick room before reporting the frame's height.
 * @sideEffect Draws the graph and, only when narrow lines need room, its owned wide sizing probe.
 */
async function drawWithRoom(
  plotly: PlotlyLibrary,
  holder: HTMLElement,
  plot: HTMLElement,
  traces: readonly unknown[],
  layout: PlotlyLayout,
  look: ChartLook,
  config: PlotlyLayout,
  readIsCurrent: () => boolean
): Promise<PlottedElement> {
  const narrow = computePlotlyLayout(layout, look, traces);
  const drawn = await plotly.react(plot, traces, narrow, config);
  if (!checkShouldMeasurePlot(drawn, layout, look, readIsCurrent)) {
    return drawn;
  }
  const room = readPlotRoom(plot);
  const wide = computeWidePlotlyLayout(layout, look, traces);
  const wideRoom = await readWideRoom(plotly, holder, traces, wide);
  if (!readIsCurrent()) {
    return drawn;
  }
  const growth = Math.ceil(room - wideRoom);
  if (growth <= 0) {
    return drawn;
  }
  return drawWithGrowth(plotly, plot, traces, narrow, config, growth);
}

/** @sideEffect Draws and purges only this chart's hidden wide-layout measurement graph. */
async function readWideRoom(
  plotly: PlotlyLibrary,
  holder: HTMLElement,
  traces: readonly unknown[],
  layout: PlotlyLayout
): Promise<number> {
  const wrapper = document.createElement('div');
  wrapper.dataset.wideProbe = '';
  const probe = document.createElement('div');
  wrapper.append(probe);
  holder.append(wrapper);
  try {
    await plotly.react(probe, traces, layout, {staticPlot: true});
    return readPlotRoom(probe);
  } finally {
    plotly.purge(probe);
    wrapper.remove();
  }
}

function readPlotRoom(plot: HTMLElement): number {
  const size = (plot as PlottedElement)._fullLayout._size as
    | {readonly t: number; readonly b: number}
    | undefined;
  if (size === undefined) {
    throw new Error('Plotly did not provide its drawn plot bounds.');
  }
  return size.t + size.b;
}

function computeBrush(picking: FigurePicking | undefined, layout: PlotlyLayout): 'lasso' | 'select' {
  if (picking !== undefined && !picking.binding.channels.includes('point')) {
    return picking.binding.channels.includes('points') ? 'lasso' : 'select';
  }
  return layout.dragmode === 'lasso' ? 'lasso' : 'select';
}

function checkIsZoomable(layout: PlotlyLayout): boolean {
  return Object.entries(layout).some(([key, value]) => {
    if (/^scene\d*$/.test(key)) {
      return true;
    }
    const axis = value as {readonly fixedrange?: unknown} | undefined;
    return /^[xy]axis\d*$/.test(key) && axis?.fixedrange !== true;
  });
}

function checkShouldMeasurePlot(
  plot: PlottedElement,
  layout: PlotlyLayout,
  look: ChartLook,
  readIsCurrent: () => boolean
): boolean {
  if (!readIsCurrent()) {
    return false;
  }
  if (plot.dataset.plotShape === 'scene') {
    return false;
  }
  return checkNeedsPlotRoom(plot, layout, look);
}

function checkNeedsPlotRoom(plot: PlottedElement, layout: PlotlyLayout, look: ChartLook): boolean {
  return (
    checkHasWrappedTitle(layout, look) ||
    checkMovesLegendUnder(layout, look) ||
    checkHasWrappedLegend(plot) ||
    checkHasTurnedTicks(plot)
  );
}

function checkHasWrappedTitle(layout: PlotlyLayout, look: ChartLook): boolean {
  const title = computePlotlyTitle(layout, look);
  return title !== undefined && title.text.includes('<br>');
}

function checkHasWrappedLegend(plot: PlottedElement): boolean {
  const legend = plot._fullLayout.legend as {readonly orientation?: string} | undefined;
  if (legend === undefined || legend.orientation !== 'h') {
    return false;
  }
  const rows = new Set(
    [...plot.querySelectorAll('.legend .traces')].map(element =>
      Math.round(element.getBoundingClientRect().top)
    )
  );
  return rows.size > 1;
}

function checkHasTurnedTicks(plot: HTMLElement): boolean {
  return [...plot.querySelectorAll('.xtick text')].some(
    tick => tick.getAttribute('transform')?.includes('rotate') === true
  );
}

/** @sideEffect Redraws the owned plot with enough room for its narrow labels. */
async function drawWithGrowth(
  plotly: PlotlyLibrary,
  plot: HTMLElement,
  traces: readonly unknown[],
  layout: PlotlyLayout,
  config: PlotlyLayout,
  growth: number
): Promise<PlottedElement> {
  if (typeof layout.height === 'number') {
    return plotly.react(plot, traces, {...layout, height: layout.height + growth}, config);
  }
  setPlotGrowth(plot, growth);
  const drawn = await plotly.react(plot, traces, layout, config);
  // `react` keeps the size it first measured, so the plot measures its grown box again to fill it.
  await plotly.relayout(plot, {autosize: true});
  return drawn;
}
