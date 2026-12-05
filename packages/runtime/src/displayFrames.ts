/*
 * A display frame draws one cell's figure on the sandbox origin, so markup and specs from notebook code
 * never enter the app's document. The host posts the figure in, and hears back only from that frame.
 */

import * as v from 'valibot';

import type {createChartPickReceiver} from '#/chartPickReceiver.ts';
import {MAX_MESSAGES_PER_SECOND} from '#/createRuntimeHost.ts';
import {admitPickMessage} from '#/lib/chartPickAdmission.ts';
import type {ChartPickPart} from '#/schemas/chartPicks.ts';
import {checkIsDrawableControl, controlDescriptorSchema} from '#/schemas/controls.ts';
import type {ControlDescriptor} from '#/schemas/controls.ts';
import {chartRedrawSchema, checkHasChartRedrawMap} from '#/schemas/displays.ts';
import type {ChartLimits, ChartRedraw, DisplayFailure, FigureValue} from '#/schemas/displays.ts';
import {
  chartLimitsMessageSchema,
  chartZoomMessageSchema,
  displayFailedMessageSchema,
  MAX_ERROR_LENGTH,
  RUNTIME_CHANNEL
} from '#/schemas/messages.ts';
import type {DisplayFrameMessage, FrameTheme} from '#/schemas/messages.ts';

/*
 * Schemas.
 */

const displayPointerSchema = v.strictObject({
  channel: v.literal(RUNTIME_CHANNEL),
  type: v.literal('display-pointer')
});

const displayProgressSchema = v.strictObject({
  channel: v.literal(RUNTIME_CHANNEL),
  type: v.literal('display-progress'),
  phase: v.picklist(['loading', 'drawing'])
});

/*
 * Helpers.
 */

/**
 * A sandbox can miss its mouse's exit, so the host completes it on the next mouse move in its document.
 * @sideEffect Relays exits for this frame until the returned removal.
 */
export function followDisplayPointer(frame: HTMLIFrameElement, sandboxOrigin: string): () => void {
  const owner = frame.ownerDocument;
  const state = {isInside: false};
  const receive = (event: MessageEvent): void => {
    if (
      checkIsTrustedFrameEvent(event, frame, sandboxOrigin) &&
      v.safeParse(displayPointerSchema, event.data).success
    ) {
      state.isInside = true;
    }
  };
  const leave = (event: PointerEvent): void => {
    if (!state.isInside || event.pointerType !== 'mouse' || event.target === frame) {
      return;
    }
    state.isInside = false;
    const message: DisplayFrameMessage = {channel: RUNTIME_CHANNEL, type: 'leave-display'};
    frame.contentWindow?.postMessage(message, sandboxOrigin);
  };
  owner.defaultView?.addEventListener('message', receive);
  owner.addEventListener('pointermove', leave, {capture: true});
  return () => {
    owner.defaultView?.removeEventListener('message', receive);
    owner.removeEventListener('pointermove', leave, {capture: true});
  };
}

/**
 * Posts the figure to the frame, which draws it in `theme`. A figure the frame already shows, in the
 * same theme, is left as it is, so a reader's hover or focus on it stays.
 * @sideEffect Posts to the frame's window, on the sandbox origin only.
 */
export function showDisplay(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  display: FigureValue,
  theme: FrameTheme
): void {
  const message: DisplayFrameMessage = {channel: RUNTIME_CHANNEL, type: 'show-display', display, theme};
  frame.contentWindow?.postMessage(message, sandboxOrigin);
}

/**
 * Hears the frame say its figure drew nothing, and why. Cell code can post as the frame, so the failure
 * is a reason to offer a fresh frame or say so, never more.
 * @sideEffect Listens for the window's messages until the returned removal.
 */
export function listenForDisplayFailure(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  onFailure: (failure: DisplayFailure) => void
): () => void {
  const handleMessage = (event: MessageEvent): void => {
    const isFromFrame =
      event.isTrusted && event.origin === sandboxOrigin && event.source === frame.contentWindow;
    if (!isFromFrame) {
      return;
    }
    const parsed = v.safeParse(displayFailedMessageSchema, event.data);
    if (parsed.success) {
      onFailure(parsed.output.failure);
    }
  };
  window.addEventListener('message', handleMessage);
  return () => window.removeEventListener('message', handleMessage);
}

/**
 * Separates a library's own stall watch from the host's drawing deadline.
 * @sideEffect Listens for this frame's progress until the returned removal.
 */
export function listenForDisplayProgress(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  onProgress: (phase: 'loading' | 'drawing') => void
): () => void {
  const receive = (event: MessageEvent): void => {
    if (!checkIsTrustedFrameEvent(event, frame, sandboxOrigin)) {
      return;
    }
    const parsed = v.safeParse(displayProgressSchema, event.data);
    if (parsed.success) {
      onProgress(parsed.output.phase);
    }
  };
  window.addEventListener('message', receive);
  return () => window.removeEventListener('message', receive);
}

/** @sideEffect Posts the authoritative selection to the figure. */
export function showChartPick(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  bindingId: string,
  pick: readonly ChartPickPart[]
): void {
  const message: DisplayFrameMessage = {channel: RUNTIME_CHANNEL, type: 'show-pick', bindingId, pick};
  frame.contentWindow?.postMessage(message, sandboxOrigin);
}

/** @sideEffect Mirrors a recorded pick without granting it a live binding. */
export function showRecordedLegendPick(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  controlId: number,
  pick: readonly ChartPickPart[]
): void {
  const message: DisplayFrameMessage = {channel: RUNTIME_CHANNEL, type: 'show-legend-pick', controlId, pick};
  frame.contentWindow?.postMessage(message, sandboxOrigin);
}

/** @sideEffect Posts a reset to the current figure on its sandbox origin. */
export function resetChartZoom(frame: HTMLIFrameElement, sandboxOrigin: string): void {
  const message: DisplayFrameMessage = {channel: RUNTIME_CHANNEL, type: 'reset-zoom'};
  frame.contentWindow?.postMessage(message, sandboxOrigin);
}

/** @sideEffect Observes the current frame's zoom until the returned removal. */
export function listenForChartZoom(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  onZoom: (isZoomed: boolean) => void
): () => void {
  const receive = (event: MessageEvent): void => {
    if (!checkIsTrustedFrameEvent(event, frame, sandboxOrigin)) {
      return;
    }
    const parsed = v.safeParse(chartZoomMessageSchema, event.data);
    if (parsed.success) {
      onZoom(parsed.output.isZoomed);
    }
  };
  window.addEventListener('message', receive);
  return () => window.removeEventListener('message', receive);
}

/**
 * @sideEffect Answers ordered limits requests only while their frame and base figure remain current.
 */
export function listenForChartLimits(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  readFigure: () => Extract<FigureValue, {kind: 'svg'}> | undefined,
  onLimits: (chartId: number, limits: ChartLimits | undefined) => Promise<ChartRedraw | undefined>,
  onRedraw: (redraw: ChartRedraw) => void
): () => void {
  const state = {
    isReleased: false,
    generation: 0,
    latestRequest: -1,
    windowStart: performance.now(),
    messages: 0
  };
  const onLoad = (): void => {
    state.generation += 1;
    state.latestRequest = -1;
    state.windowStart = performance.now();
    state.messages = 0;
  };
  const receive = (event: MessageEvent): void => {
    if (!checkIsTrustedFrameEvent(event, frame, sandboxOrigin)) {
      return;
    }
    const now = performance.now();
    if (now - state.windowStart >= 1000) {
      state.windowStart = now;
      state.messages = 0;
    }
    state.messages += 1;
    if (state.messages > MAX_MESSAGES_PER_SECOND) {
      return;
    }
    const parsed = v.safeParse(chartLimitsMessageSchema, event.data);
    if (!parsed.success || parsed.output.requestId <= state.latestRequest) {
      return;
    }
    const figure = readFigure();
    const {chartId, requestId, limits} = parsed.output;
    if (figure === undefined || figure.chartId !== chartId || figure.zoom === undefined) {
      return;
    }
    state.latestRequest = requestId;
    const source = frame.contentWindow;
    const generation = state.generation;
    const readIsCurrent = (): boolean =>
      !state.isReleased &&
      state.generation === generation &&
      state.latestRequest === requestId &&
      source !== null &&
      frame.contentWindow === source &&
      readFigure() === figure;
    const answer = async (): Promise<void> => {
      const reply = await computeChartRedrawReply(figure, chartId, () => onLimits(chartId, limits));
      if (!readIsCurrent()) {
        return;
      }
      if (reply.redraw !== undefined) {
        onRedraw(reply.redraw);
      }
      if (readIsCurrent()) {
        source?.postMessage(
          {channel: RUNTIME_CHANNEL, type: 'show-chart-redraw', requestId, chartId, ...reply},
          sandboxOrigin
        );
      }
    };
    void answer();
  };
  frame.addEventListener('load', onLoad);
  window.addEventListener('message', receive);
  return () => {
    state.isReleased = true;
    frame.removeEventListener('load', onLoad);
    window.removeEventListener('message', receive);
  };
}

/**
 * Axes and row count stay fixed for a binding, while its value may change.
 * @sideEffect Accepts ordered picks only from the current figure and binding.
 */
export function listenForChartPick(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  readControl: () => Extract<ControlDescriptor, {readonly kind: 'chartPick'}> | undefined,
  onPick: (pick: readonly ChartPickPart[]) => void,
  source: 'live' | 'recorded' = 'live'
): () => void {
  const state = {
    control: snapshotOptionalControl(readControl()),
    windowStart: performance.now(),
    messages: 0,
    pending: 0,
    isReleased: false,
    receiver: undefined as ReturnType<typeof createChartPickReceiver> | undefined,
    loading: undefined as Promise<void> | undefined
  };
  /** @sideEffect Advances the listener's per-second message count. */
  const checkIsWithinRate = (): boolean => {
    const now = performance.now();
    if (now - state.windowStart >= 1000) {
      state.windowStart = now;
      state.messages = 0;
    }
    state.messages += 1;
    return state.messages <= MAX_MESSAGES_PER_SECOND;
  };
  /** @sideEffect Replaces the membership snapshot when a new binding arrives. */
  const readBindingSnapshot = (
    control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>
  ): Extract<ControlDescriptor, {readonly kind: 'chartPick'}> => {
    if (state.control !== undefined && state.control.bindingId === control.bindingId) {
      return state.control;
    }
    const snapshot = snapshotControl(control);
    state.control = snapshot;
    return snapshot;
  };
  const receivePick = (
    data: unknown,
    control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>
  ): void => {
    if (state.receiver !== undefined) {
      state.receiver(data, control);
      return;
    }
    if (state.pending >= MAX_MESSAGES_PER_SECOND) {
      return;
    }
    state.pending += 1;
    state.loading ??= import('#/chartPickReceiver.ts').then(({createChartPickReceiver}) => {
      if (!state.isReleased) {
        state.receiver = createChartPickReceiver(source, onPick);
      }
    });
    void state.loading.then(() => {
      state.pending -= 1;
      if (!state.isReleased && readControl()?.bindingId === control.bindingId) {
        state.receiver?.(data, control);
      }
    });
  };
  const receive = (event: MessageEvent): void => {
    if (!checkIsTrustedFrameEvent(event, frame, sandboxOrigin)) {
      return;
    }
    if (!checkIsWithinRate()) {
      return;
    }
    const control = readControl();
    if (control === undefined) {
      return;
    }
    const data: unknown = event.data;
    if (!checkIsPickMessage(data, control, source) || !admitPickMessage(data)) {
      return;
    }
    receivePick(data, readBindingSnapshot(control));
  };
  window.addEventListener('message', receive);
  return () => {
    state.isReleased = true;
    window.removeEventListener('message', receive);
  };
}

/*
 * Helpers.
 */

/** @sideEffect Asks the retained figure for fresh geometry and bounds any failure. */
async function computeChartRedrawReply(
  figure: Extract<FigureValue, {kind: 'svg'}>,
  chartId: number,
  redrawChart: () => Promise<ChartRedraw | undefined>
): Promise<{redraw?: ChartRedraw; error?: string}> {
  try {
    const redraw = await redrawChart();
    if (redraw !== undefined && !checkIsValidChartRedraw(figure, chartId, redraw)) {
      throw new Error('The chart redraw is invalid.');
    }
    return redraw === undefined ? {} : {redraw};
  } catch (error) {
    return {error: (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH)};
  }
}

function checkIsValidChartRedraw(
  figure: Extract<FigureValue, {kind: 'svg'}>,
  chartId: number,
  redraw: ChartRedraw
): boolean {
  return (
    v.is(chartRedrawSchema, redraw) &&
    redraw.chartId === chartId &&
    checkHasChartRedrawMap(figure.pick, redraw)
  );
}

function checkIsTrustedFrameEvent(
  event: MessageEvent,
  frame: HTMLIFrameElement,
  sandboxOrigin: string
): boolean {
  return event.isTrusted && event.origin === sandboxOrigin && event.source === frame.contentWindow;
}

function snapshotOptionalControl(
  control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}> | undefined
): Extract<ControlDescriptor, {readonly kind: 'chartPick'}> | undefined {
  if (control === undefined) {
    return undefined;
  }
  return snapshotControl(control);
}

/** Rejects unrelated traffic before loading selection validation. */
function checkIsPickMessage(
  data: unknown,
  control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>,
  source: 'live' | 'recorded'
): boolean {
  if (!checkHasPickHeader(data) || data.channel !== RUNTIME_CHANNEL) {
    return false;
  }
  const type = source === 'recorded' ? 'recorded-legend-pick' : 'chart-pick';
  const identity = source === 'recorded' ? data.controlId : data.bindingId;
  const expected = source === 'recorded' ? control.id : control.bindingId;
  return data.type === type && identity === expected;
}

function checkHasPickHeader(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null && 'channel' in data && 'type' in data;
}

function snapshotControl(
  control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>
): Extract<ControlDescriptor, {readonly kind: 'chartPick'}> {
  const parsed = v.safeParse(controlDescriptorSchema, control, {abortEarly: true});
  if (!parsed.success || parsed.output.kind !== 'chartPick' || !checkIsDrawableControl(parsed.output)) {
    throw new Error('Invalid chart pick control for display frame.');
  }
  return parsed.output;
}
