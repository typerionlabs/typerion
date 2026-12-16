/*
 * A display frame: where the host draws one cell's figure. It lives on the sandbox origin, like a view,
 * so markup and specs from notebook code never enter the app's document, and it takes the same inks
 * and theme as a view does. The host posts the figure in, and the frame reports its height out.
 */

import {PALETTE} from '@typerionlabs/ui/palette';
import * as v from 'valibot';

import {checkHasChartRedrawMap} from '#/lib/chartRedrawMap.ts';
import {loadChartFont, waitForChartFont} from '#/sandbox/display/chartFont.ts';
import {checkIsLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {showPlotly, type PlotlyDrawing} from '#/sandbox/display/plotlyDisplay.ts';
import {showSvg} from '#/sandbox/display/svgDisplay.ts';
import {attachSvgZoom} from '#/sandbox/display/svgZoom.ts';
import {checkIsNarrow, showVegaLite} from '#/sandbox/display/vegaDisplay.ts';
import type {FigureInteractions, FigurePicking} from '#/sandbox/display/vegaDisplay.ts';
import {readSettledHeight} from '#/sandbox/frameSize.ts';
import {createGestureHint} from '#/sandbox/gestureHint.ts';
import {forwardFrameShortcuts} from '#/sandbox/view.ts';
import {applyViewTheme, VIEW_CSS} from '#/sandbox/views.ts';
import {readParentOrigin} from '#/sandboxConfig.ts';
import type {ChartBins, ChartPickPart} from '#/schemas/chartPicks.ts';
import {displayFrameMessageSchema} from '#/schemas/displayMessages.ts';
import type {DisplayFrameMessage} from '#/schemas/displayMessages.ts';
import type {
  ChartLimits,
  ChartMark,
  ChartRedraw,
  DisplayFailure,
  FigureValue,
  SvgAxisMap,
  SvgPickMap
} from '#/schemas/displays.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {FrameTheme} from '#/schemas/messages.ts';
import {CHART_FONT_STACK} from '#/theme.ts';

/*
 * Types.
 */

type PlotlyFigure = Extract<FigureValue, {readonly kind: 'plotly'}>;
type SvgFigure = Extract<FigureValue, {readonly kind: 'svg'}>;

type SvgBand = Extract<SvgAxisMap, {kind: 'bands'}>['bands'][number];

type SvgContinuousAxis = Extract<SvgAxisMap, {kind: 'continuous'}>;

type SvgLegend = NonNullable<SvgPickMap['legend']>;

type SvgZoomMap = NonNullable<SvgFigure['zoom']>;

type PendingRedraw = {
  readonly requestId: number;
  readonly chartId: number;
  readonly readIsCurrent: () => boolean;
  readonly resolve: (redraw: ChartRedraw | undefined) => void;
};

/*
 * Constants.
 */

/** Omitted and empty mark parts or panel lists draw the same figure. */
const EMPTY_MARK_PARTS: readonly never[] = [];

const DISPLAY_CSS = `${VIEW_CSS}
body { font-family: ${CHART_FONT_STACK}; }
/* Geometric glyphs keep scaled live SVGs and saved SVG images on the same outlines. */
:where(svg) { display: block; max-width: 100%; height: auto; margin-inline: auto; text-rendering: geometricPrecision; }
:where([data-display]) { width: 100%; }
/* An inline embed adds a font-dependent baseline gap outside the SVG envelope. */
[data-display].vega-embed { display: block; }
[data-marks-error], [data-redraw-error] { margin: 0.5rem 0 0; font-size: 12px; color: light-dark(${PALETTE.light.textMuted}, ${PALETTE.dark.textMuted}); }`;

/*
 * Script.
 */

const parentOrigin = readParentOrigin(document, window.location.href);
forwardFrameShortcuts(parentOrigin, RUNTIME_CHANNEL);

const style = document.createElement('style');
style.textContent = DISPLAY_CSS;
document.head.append(style);

/** A font failure belongs to the next figure, not an unhandled rejection during frame startup. */
const chartFont = loadChartFont(document.fonts);
void chartFont.catch(() => undefined);

const root = document.createElement('div');
root.setAttribute('data-display', '');
document.body.append(root);

const state: {
  /** Counts each draw, so a draw that awaits its library and is overtaken draws nothing. */
  shown: number;
  isPointerInside: boolean;
  /** True until the latest figure has drawn. The frame starts empty, which is not the figure either. */
  isPending: boolean;
  /** The latest figure, so the same one again is left as it is. */
  latest: {readonly display: FigureValue; readonly theme: FrameTheme} | undefined;
  /** Releases the drawn figure: its library's view and listeners, and its hover. */
  release: (() => void) | undefined;
  /** Whether the latest figure drew for a narrow frame, and the frame's width then. */
  wasNarrow: boolean;
  drawnWidth: number;
  checkIsTitleRewrapped: (() => boolean) | undefined;
  pick: readonly ChartPickPart[];
  revision: number;
  showPick: ((pick: readonly ChartPickPart[]) => void) | undefined;
  resetZoom: (() => void | Promise<unknown>) | undefined;
  nextRedraw: number;
  redraw: PendingRedraw | undefined;
  redrawError: HTMLElement | undefined;
} = {
  shown: 0,
  isPointerInside: false,
  isPending: true,
  latest: undefined,
  release: undefined,
  wasNarrow: checkIsNarrow(),
  drawnWidth: document.documentElement.clientWidth,
  checkIsTitleRewrapped: undefined,
  pick: [],
  revision: 0,
  showPick: undefined,
  resetZoom: undefined,
  nextRedraw: 0,
  redraw: undefined,
  redrawError: undefined
};

new ResizeObserver(() => {
  // A width that draws the chart again is reported pending, with the drawing still shown, so whoever
  // reads the size knows a new one is on its way.
  const shouldRedraw = checkShouldRedrawForWidth();
  if (shouldRedraw) {
    state.isPending = true;
  }
  reportSize();
  // Drawn in a task of its own, outside this delivery, since a chart drawn again can grow taller, and a
  // size that changes while the observer delivers would go unobserved. Not in an animation frame, which
  // a browser holds back in a frame scrolled off the screen.
  if (shouldRedraw) {
    setTimeout(() => {
      if (state.latest !== undefined) {
        void draw(state.latest.display, state.latest.theme);
      }
    });
  }
}).observe(document.documentElement);

window.addEventListener('message', handleHostMessage);

root.addEventListener('pointermove', event => {
  if (event.pointerType === 'mouse' && !state.isPointerInside) {
    state.isPointerInside = true;
    window.parent.postMessage({channel: RUNTIME_CHANNEL, type: 'display-pointer'}, parentOrigin);
  }
});
root.addEventListener('pointerleave', () => {
  state.isPointerInside = false;
});

/*
 * Helpers.
 */

/** @sideEffect Draws the figure the host sent. */
function handleHostMessage(event: MessageEvent): void {
  const message = readHostMessage(event);
  if (message === undefined) {
    return;
  }
  if (message.type === 'leave-display') {
    state.isPointerInside = false;
    root.dispatchEvent(new PointerEvent('pointerleave', {pointerType: 'mouse'}));
    return;
  }
  applyHostMessage(message);
}

/** @sideEffect Draws, mirrors picks or resets the current figure for an admitted host command. */
function applyHostMessage(message: Exclude<DisplayFrameMessage, {readonly type: 'leave-display'}>): void {
  switch (message.type) {
    case 'show-display':
      showFigure(message);
      return;
    case 'show-chart-redraw':
      void applyChartRedraw(message);
      return;
    default:
      applyPickMessage(message);
  }
}

/** @sideEffect Updates the current chart's selection or zoom. */
function applyPickMessage(
  message: Extract<DisplayFrameMessage, {readonly type: 'show-pick' | 'show-legend-pick' | 'reset-zoom'}>
): void {
  switch (message.type) {
    case 'show-pick':
      showPickedParts(message);
      return;
    case 'show-legend-pick':
      showRecordedPickedParts(message);
      return;
    default:
      resetChartZoom();
  }
}

/** @sideEffect Mirrors only the current recording's semantic control. */
function showRecordedPickedParts(
  message: Extract<DisplayFrameMessage, {readonly type: 'show-legend-pick'}>
): void {
  if (state.latest?.display.legendPick?.controlId === message.controlId) {
    state.pick = message.pick;
    state.showPick?.(message.pick);
  }
}

/** @sideEffect Restores focus after the current chart finishes its reset. */
function resetChartZoom(): void {
  const reset = state.resetZoom;
  if (reset === undefined) {
    return;
  }
  const shown = state.shown;
  const chartId = readSvgChartId(state.latest?.display);
  const completion = reset();
  const request = state.nextRedraw;
  void Promise.resolve(completion).then(
    result => {
      if (
        state.nextRedraw !== request ||
        !checkCanFocusReset(shown, chartId, result, readSvgChartId(state.latest?.display))
      ) {
        return;
      }
      window.focus();
      root.focus();
    },
    () => undefined
  );
}

function checkCanFocusReset(
  shown: number,
  chartId: number | undefined,
  result: unknown,
  currentChartId: number | undefined
): boolean {
  if (state.shown === shown) {
    return true;
  }
  if (result === undefined) {
    return false;
  }
  return chartId !== undefined && chartId === currentChartId;
}

function readSvgChartId(display: FigureValue | undefined): number | undefined {
  return display?.kind === 'svg' ? display.chartId : undefined;
}

/** @sideEffect Reports unreadable messages only after checking the host's window and origin. */
function readHostMessage(event: MessageEvent): DisplayFrameMessage | undefined {
  if (!checkIsFromParent(event)) {
    return undefined;
  }
  const parsed = v.safeParse(displayFrameMessageSchema, event.data);
  if (!parsed.success) {
    reportUnreadable(event.data, parsed.issues[0].message);
    return undefined;
  }
  return parsed.output;
}

/**
 * A message a script made up, as `dispatchEvent` can, or from any other window or origin, isn't the host's.
 */
function checkIsFromParent(event: MessageEvent): boolean {
  return event.isTrusted && event.origin === parentOrigin && event.source === window.parent;
}

/**
 * The live run's figure is often the one the page drew from its record, so drawing it again would
 * replace the chart under a reader's pointer.
 * @sideEffect Draws the figure, unless it's the one shown.
 */
function showFigure(message: Extract<DisplayFrameMessage, {readonly type: 'show-display'}>): void {
  const {latest} = state;
  const hasSameBinding = checkHasSamePickBinding(latest?.display, message.display);
  if (!hasSameBinding) {
    state.pick = [];
    state.revision = 0;
  } else if (checkIsSameDrawing(latest, message)) {
    reportSize();
    return;
  }
  state.latest = {display: message.display, theme: message.theme};
  void draw(message.display, message.theme);
}

/** Recorded control identities and live capabilities belong to separate drawing lifetimes. */
function checkHasSamePickBinding(before: FigureValue | undefined, after: FigureValue): boolean {
  return (
    readBindingId(before) === readBindingId(after) &&
    before?.legendPick?.controlId === after.legendPick?.controlId
  );
}

function checkIsSameDrawing(
  latest: typeof state.latest,
  message: Extract<DisplayFrameMessage, {readonly type: 'show-display'}>
): boolean {
  if (latest === undefined) {
    return false;
  }
  return latest.theme === message.theme && checkHasSameFigure(latest.display, message.display);
}

function checkHasSameFigure(before: FigureValue, after: FigureValue): boolean {
  if (before.kind === 'plotly') {
    return checkIsSamePlotly(before, after);
  }
  if (before.kind === 'svg') {
    return checkIsSameSvg(before, after);
  }
  return after.kind === 'vega-lite' && before.specJson === after.specJson;
}

function checkIsSameSvg(before: SvgFigure, after: FigureValue): boolean {
  return after.kind === 'svg' && checkHaveSameSvgDrawing(before, after);
}

function checkHaveSameSvgDrawing(before: SvgFigure, after: SvgFigure): boolean {
  return (
    before.chartId === after.chartId &&
    checkHaveSameSvgContent(before, after) &&
    checkHaveSameOptional(before.pickMap, after.pickMap, checkHaveSameSvgMaps) &&
    checkHaveSameOptional(before.zoom, after.zoom, checkHaveSameSvgZoom)
  );
}

function checkHaveSameSvgContent(before: SvgFigure, after: SvgFigure): boolean {
  return (
    before.markup === after.markup &&
    before.marksError === after.marksError &&
    checkHaveSameEntries(before.marks, after.marks, checkIsSameMark)
  );
}

function checkHaveSameSvgZoom(before: SvgZoomMap, after: SvgZoomMap): boolean {
  return (
    before.isZoomed === after.isZoomed &&
    checkHaveSameSvgBoxes(before.box, after.box) &&
    checkHaveSameSvgCoordinates(before, after)
  );
}

function checkHaveSameSvgMaps(before: SvgPickMap, after: SvgPickMap): boolean {
  return (
    checkHaveSameSvgBoxes(before.box, after.box) &&
    checkHaveSameSvgCoordinates(before, after) &&
    checkHaveSameEntries(before.panels, after.panels, checkHaveSameSvgBoxes) &&
    checkHaveSameOptional(before.legend, after.legend, checkHaveSameSvgLegends)
  );
}

function checkHaveSameSvgCoordinates(before: SvgPickMap, after: SvgPickMap): boolean {
  return (
    checkHaveSameOptional(before.x, after.x, checkHaveSameSvgAxes) &&
    checkHaveSameOptional(before.y, after.y, checkHaveSameSvgAxes)
  );
}

function checkHaveSameSvgBoxes(before: SvgPickMap['box'], after: SvgPickMap['box']): boolean {
  return (
    before.left === after.left &&
    before.top === after.top &&
    before.width === after.width &&
    before.height === after.height
  );
}

function checkHaveSameSvgAxes(before: SvgAxisMap, after: SvgAxisMap): boolean {
  if (before.kind === 'bands') {
    return after.kind === 'bands' && checkHaveSameEntries(before.bands, after.bands, checkHaveSameSvgBands);
  }
  return after.kind === 'continuous' && checkHaveSameContinuousSvgAxes(before, after);
}

function checkHaveSameContinuousSvgAxes(before: SvgContinuousAxis, after: SvgContinuousAxis): boolean {
  return (
    before.scale === after.scale &&
    checkHaveSameEntries(before.domain, after.domain) &&
    checkHaveSameEntries(before.range, after.range) &&
    checkHaveSameOptional(before.bins, after.bins, checkHaveSameBins)
  );
}

function checkHaveSameSvgBands(before: SvgBand, after: SvgBand): boolean {
  return before.category === after.category && before.start === after.start && before.end === after.end;
}

function checkHaveSameBins(before: ChartBins, after: ChartBins): boolean {
  return before.closed === after.closed && checkHaveSameEntries(before.edges, after.edges);
}

function checkHaveSameSvgLegends(before: SvgLegend, after: SvgLegend): boolean {
  return (
    before.extent === after.extent &&
    checkHaveSameEntries(before.categories, after.categories) &&
    checkHaveSameEntries(before.colors, after.colors)
  );
}

function checkIsSameMark(before: ChartMark, after: ChartMark): boolean {
  return (
    before.x === after.x &&
    before.y === after.y &&
    checkHaveSameEntries(before.lines, after.lines) &&
    checkHaveSameEntries(before.box, after.box)
  );
}

function checkHaveSameOptional<T>(
  before: T | undefined,
  after: T | undefined,
  checkAreSame: (before: T, after: T) => boolean
): boolean {
  if (before === after) {
    return true;
  }
  if (before === undefined || after === undefined) {
    return false;
  }
  return checkAreSame(before, after);
}

function checkHaveSameEntries<T>(
  before: readonly T[] = EMPTY_MARK_PARTS,
  after: readonly T[] = EMPTY_MARK_PARTS,
  checkAreSame: (before: T, after: T) => boolean = checkAreSameValues
): boolean {
  if (before.length !== after.length) {
    return false;
  }
  for (let index = 0; index < before.length; index += 1) {
    if (!checkAreSame(before[index], after[index])) {
      return false;
    }
  }
  return true;
}

function checkAreSameValues<T>(before: T, after: T): boolean {
  return before === after;
}

/** @sideEffect Updates the current chart's pick without replacing its drawing. */
function showPickedParts(message: Extract<DisplayFrameMessage, {readonly type: 'show-pick'}>): void {
  if (message.bindingId === readBindingId(state.latest?.display)) {
    state.pick = message.pick;
    state.showPick?.(message.pick);
  }
}

/** @sideEffect Draws the figure, and reports the frame's size once it has, or why it drew nothing. */
function draw(display: FigureValue, theme: FrameTheme): Promise<void> {
  retireChartRedraw();
  state.wasNarrow = checkIsNarrow();
  state.drawnWidth = document.documentElement.clientWidth;
  state.shown += 1;
  const token = state.shown;
  state.isPending = true;
  const readIsCurrent = (): boolean => token === state.shown;
  return drawFigure(display, theme, readIsCurrent).then(
    () => {
      if (!readIsCurrent()) {
        return;
      }
      state.isPending = false;
      // Said once more as the draw ends, since a figure the same height as before resizes nothing.
      reportSize();
    },
    (error: unknown) => {
      if (!readIsCurrent()) {
        return;
      }
      console.error('The figure could not be drawn.', error);
      // The frame stays pending, so a recorded box keeps its height while the page offers a fresh frame
      // or says what went wrong.
      postFailed(checkIsLoadFailure(error) ? 'load' : 'draw');
    }
  );
}

/** @sideEffect Releases the last figure, and draws this one into the frame. */
async function drawFigure(
  display: FigureValue,
  theme: FrameTheme,
  readIsCurrent: () => boolean
): Promise<void> {
  applyViewTheme(document, theme);
  // A figure drawn again keeps the reader's focus on it.
  const focus = document.activeElement === root ? 'restore' : 'preserve';
  releaseFigure();
  // Said before any wait, so the frame's own bounds cover the time until drawing starts: the font's
  // wait, then the library's stall watch.
  postProgress('loading');
  await waitForChartFont(chartFont);
  if (!readIsCurrent()) {
    return;
  }
  const release = await drawKind(display, theme, readIsCurrent);
  commitFigure(release, readIsCurrent, focus);
}

/** @sideEffect Releases a retired draw, or publishes the current figure and restores its focus. */
function commitFigure(
  release: (() => void) | undefined,
  readIsCurrent: () => boolean,
  focus: 'restore' | 'preserve'
): void {
  if (!readIsCurrent()) {
    release?.();
    return;
  }
  state.release = release;
  if (focus === 'restore') {
    root.focus();
  }
}

/** @sideEffect Releases the drawn figure's library view, listeners and hover. */
function releaseFigure(): void {
  const release = state.release;
  state.release = undefined;
  state.showPick = undefined;
  state.resetZoom = undefined;
  state.checkIsTitleRewrapped = undefined;
  state.redrawError?.remove();
  state.redrawError = undefined;
  postZoom(false);
  release?.();
}

/** @sideEffect Draws the figure into the frame, and returns its release, if it holds anything. */
async function drawKind(
  display: FigureValue,
  theme: FrameTheme,
  readIsCurrent: () => boolean
): Promise<(() => void) | undefined> {
  const picking = createFigurePicking(display, readIsCurrent);
  if (display.kind === 'svg') {
    postProgress('drawing');
    return drawSvg(display, picking, createFigureZooming(readIsCurrent), readIsCurrent);
  }
  const interactions: FigureInteractions = {
    picking,
    zoom: createFigureZooming(readIsCurrent),
    onDrawing: () => postProgress('drawing')
  };
  if (display.kind === 'plotly') {
    return rememberPlotlyDrawing(
      await showPlotly(root, display, theme, readIsCurrent, interactions),
      readIsCurrent
    );
  }
  return showVegaLite(root, display, theme, readIsCurrent, interactions);
}

/** @sideEffect Gives the host a separate drawing deadline after the library's stall watch ends. */
function postProgress(phase: 'loading' | 'drawing'): void {
  window.parent.postMessage({channel: RUNTIME_CHANNEL, type: 'display-progress', phase}, parentOrigin);
}

/** @sideEffect Owns the native drawing's gesture listeners and shared reset callback. */
function drawSvg(
  display: SvgFigure,
  picking: FigurePicking | undefined,
  zooming: FigureInteractions['zoom'],
  readIsCurrent: () => boolean
): (() => void) | undefined {
  const release = showSvg(root, display, picking);
  if (display.zoom === undefined) {
    return release;
  }
  try {
    const releaseZoom = drawSvgZoom(display, picking, zooming, readIsCurrent);
    return () => {
      releaseZoom();
      release?.();
    };
  } catch (error) {
    release?.();
    throw error;
  }
}

/** @sideEffect Attaches zoom controls and restores the root's attributes on release. */
function drawSvgZoom(
  display: SvgFigure,
  picking: FigurePicking | undefined,
  zooming: FigureInteractions['zoom'],
  readIsCurrent: () => boolean
): () => void {
  const svg = root.querySelector('svg');
  if (svg === null || display.zoom === undefined) {
    throw new Error('A zoomable chart must contain an SVG.');
  }
  const restoreAttributes = prepareSvgZoomFocus(svg);
  try {
    const zoom = attachSvgZoom(root, display.zoom, {
      showHint: createGestureHint(root),
      onLimits: limits =>
        requestChartRedraw(display, limits, () => readIsCurrent() && !zoom.checkHasPendingGesture()),
      isPicked: picking !== undefined
    });
    zooming.onReady(zoom.reset);
    zooming.onZoom(display.zoom.isZoomed);
    return () => {
      zoom.release();
      restoreAttributes();
    };
  } catch (error) {
    restoreAttributes();
    throw error;
  }
}

/** @sideEffect Makes a zoom-only drawing keyboard reachable until the returned restoration. */
function prepareSvgZoomFocus(svg: SVGSVGElement): () => void {
  const label = root.getAttribute('aria-label');
  const tabIndex = root.getAttribute('tabindex');
  root.tabIndex = 0;
  if (label === null) {
    root.setAttribute('aria-label', svg.getAttribute('aria-label') ?? 'Chart');
  }
  return () => {
    if (label === null) {
      root.removeAttribute('aria-label');
    }
    if (tabIndex === null) {
      root.removeAttribute('tabindex');
    } else {
      root.setAttribute('tabindex', tabIndex);
    }
  };
}

/** @sideEffect Records the answer before asking the host to redraw. */
function postChartLimits(pending: PendingRedraw, limits: ChartLimits | undefined): void {
  state.redraw = pending;
  window.parent.postMessage(
    {
      channel: RUNTIME_CHANNEL,
      type: 'chart-limits',
      requestId: pending.requestId,
      chartId: pending.chartId,
      limits
    },
    parentOrigin
  );
}

/** @sideEffect Replaces the frame's sole pending redraw and asks its current host for limits. */
function requestChartRedraw(
  display: SvgFigure,
  limits: ChartLimits | undefined,
  readIsCurrent: () => boolean
): Promise<ChartRedraw | undefined> {
  if (!readIsCurrent()) {
    return Promise.resolve(undefined);
  }
  const {chartId} = display;
  if (chartId === undefined) {
    throw new Error('A zoomable chart needs its live retained drawing.');
  }
  retireChartRedraw();
  state.nextRedraw += 1;
  const requestId = state.nextRedraw;
  return new Promise(resolve =>
    postChartLimits({requestId, chartId, readIsCurrent: readIsCurrent, resolve}, limits)
  );
}

/** @sideEffect Retires a replaced drawing's pending answer without changing its current drawing. */
function retireChartRedraw(): void {
  const pending = state.redraw;
  state.redraw = undefined;
  pending?.resolve(undefined);
}

/** @sideEffect Atomically draws current geometry, then acknowledges reset completion. */
async function applyChartRedraw(
  message: Extract<DisplayFrameMessage, {type: 'show-chart-redraw'}>
): Promise<void> {
  const pending = state.redraw;
  if (!checkIsPendingRedraw(pending, message)) {
    return;
  }
  state.redraw = undefined;
  const current = readCurrentRedrawChart(pending);
  if (current === undefined || !checkRedrawAnswer(message, current.display)) {
    pending.resolve(undefined);
    return;
  }
  const {redraw} = message;
  pending.resolve(await drawChartRedraw(current, redraw));
}

/** @sideEffect Replaces the geometry only after its current answer has been admitted. */
async function drawChartRedraw(
  current: {readonly display: SvgFigure; readonly theme: FrameTheme},
  redraw: ChartRedraw
): Promise<ChartRedraw | undefined> {
  const display: SvgFigure = {
    ...current.display,
    ...redraw,
    marks: redraw.marks,
    marksError: redraw.marksError,
    pickMap: redraw.pickMap
  };
  state.latest = {display, theme: current.theme};
  await draw(display, current.theme);
  return state.latest.display === display && !state.isPending ? redraw : undefined;
}

function checkIsPendingRedraw(
  pending: PendingRedraw | undefined,
  message: Extract<DisplayFrameMessage, {type: 'show-chart-redraw'}>
): pending is PendingRedraw {
  return (
    pending !== undefined && pending.requestId === message.requestId && pending.chartId === message.chartId
  );
}

function readCurrentRedrawChart(
  pending: PendingRedraw
): {readonly display: SvgFigure; readonly theme: FrameTheme} | undefined {
  const current = state.latest;
  if (
    !pending.readIsCurrent() ||
    current?.display.kind !== 'svg' ||
    current.display.chartId !== pending.chartId
  ) {
    return undefined;
  }
  return {display: current.display, theme: current.theme};
}

/** @sideEffect Reports a failed or incomplete answer without replacing the current drawing. */
function checkRedrawAnswer(
  message: Extract<DisplayFrameMessage, {type: 'show-chart-redraw'}>,
  display: SvgFigure
): message is Extract<DisplayFrameMessage, {type: 'show-chart-redraw'}> & {redraw: ChartRedraw} {
  if (message.error !== undefined) {
    showRedrawFailure(message.error);
    return false;
  }
  if (message.redraw === undefined) {
    return false;
  }
  if (!checkHasChartRedrawMap(display.pick, message.redraw)) {
    showRedrawFailure('The chart redraw is missing its current axis map.');
    return false;
  }
  return true;
}

/** @sideEffect Shows the bounded failure while preserving the last successful drawing. */
function showRedrawFailure(reason: string): void {
  state.redrawError?.remove();
  const note = document.createElement('p');
  note.dataset.redrawError = '';
  note.setAttribute('role', 'alert');
  note.textContent = reason;
  root.append(note);
  state.redrawError = note;
  reportSize();
}

function createFigureZooming(readIsCurrent: () => boolean): FigureInteractions['zoom'] {
  return {
    onReady: reset => {
      if (readIsCurrent()) {
        state.resetZoom = () => {
          if (readIsCurrent()) {
            return reset();
          }
        };
      }
    },
    onZoom: isZoomed => {
      if (readIsCurrent()) {
        postZoom(isZoomed);
      }
    }
  };
}

/** @sideEffect Reports only the current drawing's zoom to the page's shared reset row. */
function postZoom(isZoomed: boolean): void {
  window.parent.postMessage({channel: RUNTIME_CHANNEL, type: 'chart-zoom', isZoomed}, parentOrigin);
}

function readBindingId(display: FigureValue | undefined): string | undefined {
  return display?.pick?.bindingId;
}

/**
 * True when the frame's width calls for the chart to be drawn again: as it crosses the narrow width, so
 * its legend moves, and as a narrow frame's width changes, since its legend's columns fit the width it
 * drew at, and a phone turned on its side fits two where it fitted one.
 */
function checkShouldRedrawForWidth(): boolean {
  const kind = state.latest?.display.kind;
  if (kind !== 'vega-lite' && kind !== 'plotly') {
    return false;
  }
  if (document.documentElement.clientWidth === state.drawnWidth) {
    return false;
  }
  return checkNeedsWidthRedraw();
}

/**
 * Posts the frame's content height to the app, and whether it is still drawing. A frame with no width yet
 * has no settled height, so it says it is pending.
 * @sideEffect Posts the frame's size to the app.
 */
function reportSize(): void {
  const settled = readSettledHeight(document);
  const height = settled ?? 0;
  const width = window.innerWidth;
  const isPending = state.isPending || settled === undefined;
  const accessibleName = isPending ? undefined : readFigureName();
  window.parent.postMessage(
    {channel: RUNTIME_CHANNEL, type: 'view-size', width, height, isPending, accessibleName},
    parentOrigin
  );
}

/** The drawing already owns its library's name, so the host never parses figure markup or specs. */
function readFigureName(): string {
  const drawing = root.querySelector('[role="graphics-document"], svg, img, canvas');
  const name =
    root.getAttribute('aria-label') ?? drawing?.getAttribute('aria-label') ?? drawing?.getAttribute('alt');
  return (name ?? 'Figure').slice(0, MAX_TEXT_LENGTH);
}

function checkIsSamePlotly(before: PlotlyFigure, after: FigureValue): boolean {
  if (after.kind !== 'plotly') {
    return false;
  }
  return (
    checkHasSamePlotlyPayload(before, after) && checkHasSamePlotlyInks(before.inkColors, after.inkColors)
  );
}

function checkHasSamePlotlyPayload(before: PlotlyFigure, after: PlotlyFigure): boolean {
  return (
    before.plotlyVersion === after.plotlyVersion &&
    before.alt === after.alt &&
    before.figureJson === after.figureJson
  );
}

function checkHasSameInkValues(before: PlotlyFigure['inkColors'], after: PlotlyFigure['inkColors']): boolean {
  if (before === undefined || after === undefined) {
    return false;
  }
  return before.ink === after.ink && before.grid === after.grid;
}

function checkHasSamePlotlyInks(
  before: Extract<FigureValue, {readonly kind: 'plotly'}>['inkColors'],
  after: Extract<FigureValue, {readonly kind: 'plotly'}>['inkColors']
): boolean {
  return before === after || checkHasSameInkValues(before, after);
}

function createFigurePicking(display: FigureValue, readIsCurrent: () => boolean): FigurePicking | undefined {
  const binding = display.pick ?? display.legendPick;
  if (binding === undefined) {
    return undefined;
  }
  if (state.pick.length === 0) {
    state.pick = binding.channels.map(() => ({kind: 'all'}));
  }
  const identity = computePickMessageTarget(display, binding.controlId);
  return {
    binding,
    readPick: () => state.pick,
    onReady: show => {
      if (readIsCurrent()) {
        state.showPick = show;
        show(state.pick);
      }
    },
    onPick: pick => {
      if (!readIsCurrent()) {
        return;
      }
      state.pick = pick;
      state.revision += 1;
      window.parent.postMessage(
        {channel: RUNTIME_CHANNEL, ...identity, revision: state.revision, pick},
        parentOrigin
      );
    }
  };
}

/** A recording names its semantic control, while a live drawing carries its capability. */
function computePickMessageTarget(display: FigureValue, controlId: number) {
  if (display.pick === undefined) {
    return {type: 'recorded-legend-pick', controlId};
  }
  return {type: 'chart-pick', bindingId: display.pick.bindingId};
}

/** @sideEffect Retains only the current graph's title-wrap reader. */
function rememberPlotlyDrawing(
  drawing: PlotlyDrawing | undefined,
  readIsCurrent: () => boolean
): (() => void) | undefined {
  if (drawing === undefined) {
    return undefined;
  }
  if (readIsCurrent()) {
    state.checkIsTitleRewrapped = drawing.checkIsTitleRewrapped;
  }
  return drawing.release;
}

function checkNeedsWidthRedraw(): boolean {
  return checkIsNarrow() || state.wasNarrow || state.checkIsTitleRewrapped?.() === true;
}

/** @sideEffect Tells the app the figure drew nothing, and why. */
function postFailed(failure: DisplayFailure): void {
  window.parent.postMessage({channel: RUNTIME_CHANNEL, type: 'display-failed', failure}, parentOrigin);
}

/**
 * Other channels are not the host's, so only Typerion's own unreadable message is a bug.
 * @sideEffect Logs with `console.error`.
 */
function reportUnreadable(data: unknown, reason: string): void {
  if ((data as {readonly channel?: unknown} | undefined)?.channel === RUNTIME_CHANNEL) {
    console.error(`The display frame got a message from its host that it can't read: ${reason}`);
  }
}
