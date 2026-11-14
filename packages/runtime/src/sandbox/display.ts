/*
 * A display frame: where the host draws one cell's figure. It lives on the sandbox origin, like a view,
 * so markup and specs from notebook code never enter the app's document, and it takes the same inks
 * and theme as a view does. The host posts the figure in, and the frame reports its height out.
 */

import {PALETTE} from '@typerionlabs/ui/palette';
import * as v from 'valibot';

import {CHART_FONT_FACE_CSS, loadChartFont} from '#/sandbox/display/chartFont.ts';
import {checkIsLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {showPlotly, type PlotlyDrawing} from '#/sandbox/display/plotlyDisplay.ts';
import {showSvg} from '#/sandbox/display/svgDisplay.ts';
import {checkIsNarrow, showVegaLite} from '#/sandbox/display/vegaDisplay.ts';
import type {FigureInteractions, FigurePicking} from '#/sandbox/display/vegaDisplay.ts';
import {forwardFrameShortcuts} from '#/sandbox/view.ts';
import {applyViewTheme, VIEW_CSS} from '#/sandbox/views.ts';
import {readParentOrigin} from '#/sandboxConfig.ts';
import type {ChartBins, ChartPickPart} from '#/schemas/chartPicks.ts';
import type {ChartMark, DisplayFailure, FigureValue, SvgAxisMap, SvgPickMap} from '#/schemas/displays.ts';
import {displayFrameMessageSchema, RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {DisplayFrameMessage, FrameTheme} from '#/schemas/messages.ts';
import {CHART_FONT_STACK} from '#/theme.ts';

/*
 * Types.
 */

type PlotlyFigure = Extract<FigureValue, {readonly kind: 'plotly'}>;
type SvgFigure = Extract<FigureValue, {readonly kind: 'svg'}>;

type SvgBand = Extract<SvgAxisMap, {kind: 'bands'}>['bands'][number];

type SvgContinuousAxis = Extract<SvgAxisMap, {kind: 'continuous'}>;

type SvgLegend = NonNullable<SvgPickMap['legend']>;

/*
 * Constants.
 */

/** Omitted and empty mark parts or panel lists draw the same figure. */
const EMPTY_MARK_PARTS: readonly never[] = [];

const DISPLAY_CSS = `${VIEW_CSS}
${CHART_FONT_FACE_CSS}
body { font-family: ${CHART_FONT_STACK}; }
:where(svg) { display: block; max-width: 100%; height: auto; margin-inline: auto; }
:where([data-display]) { width: 100%; }
[data-marks-error] { margin: 0.5rem 0 0; font-size: 12px; color: light-dark(${PALETTE.light.textMuted}, ${PALETTE.dark.textMuted}); }`;

/*
 * Script.
 */

const parentOrigin = readParentOrigin(document, window.location.href);
forwardFrameShortcuts(parentOrigin, RUNTIME_CHANNEL);

const style = document.createElement('style');
style.textContent = DISPLAY_CSS;
document.head.append(style);

/**
 * Every chart waits for the chart font, so none lays its words out in a fallback. It starts loading
 * now, and a failure is a figure's to report once one arrives, not an unhandled rejection before.
 */
const chartFont = loadChartFont(document.fonts);
void chartFont.catch(() => undefined);

const root = document.createElement('div');
root.setAttribute('data-display', '');
document.body.append(root);

const state: {
  /** Counts each draw, so a draw that awaits its library and is overtaken draws nothing. */
  shown: number;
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
} = {
  shown: 0,
  isPending: true,
  latest: undefined,
  release: undefined,
  wasNarrow: checkIsNarrow(),
  drawnWidth: document.documentElement.clientWidth,
  checkIsTitleRewrapped: undefined,
  pick: [],
  revision: 0,
  showPick: undefined,
  resetZoom: undefined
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
        draw(state.latest.display, state.latest.theme);
      }
    });
  }
}).observe(document.documentElement);

window.addEventListener('message', handleHostMessage);

/*
 * Helpers.
 */

/** @sideEffect Draws the figure the host sent. */
function handleHostMessage(event: MessageEvent): void {
  const message = readHostMessage(event);
  if (message === undefined) {
    return;
  }
  applyHostMessage(message);
}

/** @sideEffect Draws, mirrors picks or resets the current figure for an admitted host command. */
function applyHostMessage(message: DisplayFrameMessage): void {
  switch (message.type) {
    case 'show-pick':
      showPickedParts(message);
      return;
    case 'reset-zoom':
      void Promise.resolve(state.resetZoom?.()).then(() => {
        window.focus();
        root.focus();
      });
      return;
    default:
      showFigure(message);
  }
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
  const hasSameBinding = readBindingId(latest?.display) === readBindingId(message.display);
  if (!hasSameBinding) {
    state.pick = [];
    state.revision = 0;
  } else if (checkIsSameDrawing(latest, message)) {
    return;
  }
  state.latest = {display: message.display, theme: message.theme};
  draw(message.display, message.theme);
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
  if (after.kind !== 'svg') {
    return false;
  }
  return (
    checkHaveSameSvgContent(before, after) &&
    checkHaveSameOptional(before.pickMap, after.pickMap, checkHaveSameSvgMaps)
  );
}

function checkHaveSameSvgContent(before: SvgFigure, after: SvgFigure): boolean {
  return (
    before.markup === after.markup &&
    before.marksError === after.marksError &&
    checkHaveSameEntries(before.marks, after.marks, checkIsSameMark)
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
function draw(display: FigureValue, theme: FrameTheme): void {
  state.wasNarrow = checkIsNarrow();
  state.drawnWidth = document.documentElement.clientWidth;
  state.shown += 1;
  const token = state.shown;
  state.isPending = true;
  const isCurrent = (): boolean => token === state.shown;
  void drawFigure(display, theme, isCurrent).then(
    () => {
      if (!isCurrent()) {
        return;
      }
      state.isPending = false;
      // Said once more as the draw ends, since a figure the same height as before resizes nothing.
      reportSize();
    },
    (error: unknown) => {
      if (!isCurrent()) {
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
async function drawFigure(display: FigureValue, theme: FrameTheme, isCurrent: () => boolean): Promise<void> {
  applyViewTheme(document, theme);
  // A figure drawn again keeps the reader's focus on it.
  const focus = document.activeElement === root ? 'restore' : 'preserve';
  releaseFigure();
  await chartFont;
  if (!isCurrent()) {
    return;
  }
  const release = await drawKind(display, theme, isCurrent);
  commitFigure(release, isCurrent, focus);
}

/** @sideEffect Releases a retired draw, or publishes the current figure and restores its focus. */
function commitFigure(
  release: (() => void) | undefined,
  isCurrent: () => boolean,
  focus: 'restore' | 'preserve'
): void {
  if (!isCurrent()) {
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
  postZoom(false);
  release?.();
}

/** @sideEffect Draws the figure into the frame, and returns its release, if it holds anything. */
async function drawKind(
  display: FigureValue,
  theme: FrameTheme,
  isCurrent: () => boolean
): Promise<(() => void) | undefined> {
  const picking = createFigurePicking(display.pick, isCurrent);
  if (display.kind === 'svg') {
    return showSvg(root, display, picking);
  }
  const interactions: FigureInteractions = {picking, zoom: createFigureZooming(isCurrent)};
  if (display.kind === 'plotly') {
    return rememberPlotlyDrawing(await showPlotly(root, display, theme, isCurrent, interactions), isCurrent);
  }
  return showVegaLite(root, display, theme, isCurrent, interactions);
}

function createFigureZooming(isCurrent: () => boolean): FigureInteractions['zoom'] {
  return {
    onReady: reset => {
      if (isCurrent()) {
        state.resetZoom = () => {
          if (isCurrent()) {
            return reset();
          }
        };
      }
    },
    onZoom: isZoomed => {
      if (isCurrent()) {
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

/** @sideEffect Posts the frame's content height to the app, and whether it is still drawing. */
function reportSize(): void {
  const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
  window.parent.postMessage(
    {channel: RUNTIME_CHANNEL, type: 'view-size', height, isPending: state.isPending},
    parentOrigin
  );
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

function createFigurePicking(
  binding: FigureValue['pick'],
  isCurrent: () => boolean
): FigurePicking | undefined {
  if (binding === undefined) {
    return undefined;
  }
  return {
    binding,
    readPick: () => state.pick,
    onReady: show => {
      if (isCurrent()) {
        state.showPick = show;
        show(state.pick);
      }
    },
    onPick: pick => {
      if (!isCurrent() || readBindingId(state.latest?.display) !== binding.bindingId) {
        return;
      }
      state.pick = pick;
      state.revision += 1;
      window.parent.postMessage(
        {
          channel: RUNTIME_CHANNEL,
          type: 'chart-pick',
          bindingId: binding.bindingId,
          revision: state.revision,
          pick
        },
        parentOrigin
      );
    }
  };
}

/** @sideEffect Retains only the current graph's title-wrap reader. */
function rememberPlotlyDrawing(
  drawing: PlotlyDrawing | undefined,
  isCurrent: () => boolean
): (() => void) | undefined {
  if (drawing === undefined) {
    return undefined;
  }
  if (isCurrent()) {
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
