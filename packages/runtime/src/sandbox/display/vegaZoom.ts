/*
 * A scale-bound Vega interval owns its zoom signals. Reset clears those same signals, rather than
 * replacing the chart or guessing a domain from the drawn marks.
 */

import {computeZoomedRange} from '#/sandbox/display/zoomRange.ts';

/*
 * Types.
 */

type Spec = Record<string, unknown>;
type Channel = VegaZoomSignal['channel'];
type BoundInterval = {
  readonly name: string;
  readonly select: Spec;
};

/** One axis of a scale-bound interval, and the signal that holds its zoomed domain. */
export type VegaZoomSignal = {
  readonly channel: 'x' | 'y';
  readonly name: string;
};

export type ZoomableVegaView = {
  readonly scale: (name: string) => {readonly domain: () => readonly unknown[]} | undefined;
  readonly signal: (name: string, value?: unknown) => unknown;
  readonly runAsync: () => Promise<unknown>;
  readonly addSignalListener: (name: string, listener: (name: string, value: unknown) => void) => void;
  readonly removeSignalListener: (name: string, listener: (name: string, value: unknown) => void) => void;
};

/*
 * Constants.
 */

const CHANNELS: readonly Channel[] = ['x', 'y'];
const VIEW_KEYS = ['layer', 'hconcat', 'vconcat', 'concat'] as const;
/** How far one press of + or - zooms. */
const KEY_ZOOM = 1.25;
/** How far one press of Shift and an arrow moves the chart, as a share of what shows. */
const KEY_PAN = 0.1;
const KEY_CENTER = 0.5;
const KEY_PANS: Readonly<Record<string, Readonly<Record<Channel, number>>>> = {
  ArrowLeft: {x: -KEY_PAN, y: 0},
  ArrowRight: {x: KEY_PAN, y: 0},
  ArrowUp: {x: 0, y: KEY_PAN},
  ArrowDown: {x: 0, y: -KEY_PAN}
};

/*
 * Helpers.
 */

/** The first scale-bound interval's field signals, including legacy selection precedence. */
export function readVegaZoomSignals(spec: Record<string, unknown>): readonly VegaZoomSignal[] | undefined {
  return readSignalsInView(spec, undefined, undefined);
}

/**
 * `handleKey` zooms with + and -, moves with Shift and an arrow, and goes back with 0.
 * @sideEffect Follows the actual Vega signals until release, and zooms and resets through the same view.
 */
export function followVegaZoom(
  view: ZoomableVegaView,
  signals: readonly VegaZoomSignal[],
  onZoom: (isZoomed: boolean) => void
): {
  readonly reset: () => void | Promise<unknown>;
  readonly release: () => void;
  readonly handleKey: (
    event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault' | 'stopImmediatePropagation'>
  ) => void;
} {
  let isZoomed = false;
  let isReleased = false;
  const follow = (): void => {
    if (isReleased) {
      return;
    }
    const next = signals.some(({name}) => {
      const value = view.signal(name);
      return Array.isArray(value) && value.length > 0;
    });
    if (next !== isZoomed) {
      isZoomed = next;
      onZoom(next);
    }
  };
  for (const {name} of signals) {
    view.addSignalListener(name, follow);
  }
  const reset = (): void | Promise<unknown> => {
    if (isReleased) {
      return;
    }
    for (const {name} of signals) {
      view.signal(name, undefined);
    }
    return view.runAsync();
  };
  return {
    reset,
    release: () => {
      if (isReleased) {
        return;
      }
      isReleased = true;
      for (const {name} of signals) {
        view.removeSignalListener(name, follow);
      }
    },
    handleKey: event => {
      const step = isReleased ? undefined : readKeyStep(event);
      if (step === undefined) {
        return;
      }
      // The hover details' own arrows step through the marks, so a zoom's keys stop here.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (step === 'reset') {
        void reset();
        return;
      }
      for (const {channel, name} of signals) {
        const range = readRange(view, channel);
        if (range !== undefined) {
          view.signal(name, computeZoomedRange(range, KEY_CENTER, step.scale, step.shift[channel]));
        }
      }
      void view.runAsync();
    }
  };
}

function readKeyStep(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey'>
): 'reset' | {readonly scale: number; readonly shift: Readonly<Record<Channel, number>>} | undefined {
  if (event.key === '+' || event.key === '=') {
    return {scale: KEY_ZOOM, shift: {x: 0, y: 0}};
  }
  if (event.key === '-') {
    return {scale: 1 / KEY_ZOOM, shift: {x: 0, y: 0}};
  }
  if (event.key === '0') {
    return 'reset';
  }
  const shift = event.shiftKey ? KEY_PANS[event.key] : undefined;
  return shift === undefined ? undefined : {scale: 1, shift};
}

/** A channel's drawn domain as numbers, or `undefined` where the chart has no such continuous scale. */
function readRange(view: ZoomableVegaView, channel: Channel): readonly [number, number] | undefined {
  let domain: readonly unknown[] | undefined;
  try {
    domain = view.scale(channel)?.domain();
  } catch {
    // Vega throws for a scale name the chart lacks, as a concatenated chart's are its own.
    return undefined;
  }
  if (domain === undefined || domain.length < 2) {
    return undefined;
  }
  const range = [toNumber(domain[0]), toNumber(domain.at(-1))] as const;
  return Number.isFinite(range[0]) && Number.isFinite(range[1]) ? range : undefined;
}

function toNumber(value: unknown): number {
  return value instanceof Date ? value.getTime() : Number(value);
}

function readSignalsInView(
  spec: Spec,
  inheritedX: string | undefined,
  inheritedY: string | undefined
): readonly VegaZoomSignal[] | undefined {
  const x = readOwnChannelField(spec, 'x');
  const y = readOwnChannelField(spec, 'y');
  const bound = readBoundInterval(spec);
  if (bound !== undefined) {
    const signals = readIntervalSignals(
      bound,
      x ?? readLayerField(spec.layer, 'x') ?? inheritedX,
      y ?? readLayerField(spec.layer, 'y') ?? inheritedY
    );
    if (signals.length > 0) {
      return signals;
    }
  }
  return readComposedSignals(spec, x ?? inheritedX, y ?? inheritedY);
}

function readIntervalSignals(
  bound: BoundInterval,
  x: string | undefined,
  y: string | undefined
): readonly VegaZoomSignal[] {
  const encodings = Array.isArray(bound.select.encodings) ? bound.select.encodings : CHANNELS;
  const signals: VegaZoomSignal[] = [];
  for (const channel of CHANNELS) {
    if (!encodings.includes(channel)) {
      continue;
    }
    const field = channel === 'x' ? x : y;
    if (field !== undefined) {
      signals.push({channel, name: `${bound.name}_${field}`});
    }
  }
  return signals;
}

function readComposedSignals(
  spec: Spec,
  x: string | undefined,
  y: string | undefined
): readonly VegaZoomSignal[] | undefined {
  for (const key of VIEW_KEYS) {
    const signals = readViewSignals(spec[key], x, y);
    if (signals !== undefined) {
      return signals;
    }
  }
  if (checkIsRecord(spec.spec)) {
    return readSignalsInView(spec.spec, x, y);
  }
  return undefined;
}

function readViewSignals(
  views: unknown,
  x: string | undefined,
  y: string | undefined
): readonly VegaZoomSignal[] | undefined {
  if (!Array.isArray(views)) {
    return undefined;
  }
  for (const view of views) {
    if (!checkIsRecord(view)) {
      continue;
    }
    const signals = readSignalsInView(view, x, y);
    if (signals !== undefined) {
      return signals;
    }
  }
  return undefined;
}

function readBoundInterval(spec: Spec): BoundInterval | undefined {
  if (spec.selection) {
    return readLegacyInterval(spec.selection);
  }
  return readModernInterval(spec.params);
}

function readLegacyInterval(selections: unknown): BoundInterval | undefined {
  if (!checkIsRecord(selections)) {
    return undefined;
  }
  for (const [name, select] of Object.entries(selections)) {
    if (checkIsRecord(select) && select.type === 'interval' && select.bind === 'scales') {
      return {name, select};
    }
  }
  return undefined;
}

function readModernInterval(params: unknown): BoundInterval | undefined {
  if (!Array.isArray(params)) {
    return undefined;
  }
  for (const param of params) {
    if (!checkIsRecord(param) || param.bind !== 'scales' || typeof param.name !== 'string') {
      continue;
    }
    if (param.select === 'interval') {
      return {name: param.name, select: {}};
    }
    if (checkIsRecord(param.select) && param.select.type === 'interval') {
      return {name: param.name, select: param.select};
    }
  }
  return undefined;
}

function readOwnChannelField(spec: Spec, channel: Channel): string | undefined {
  const encoding = checkIsRecord(spec.encoding) ? spec.encoding[channel] : undefined;
  if (checkIsRecord(encoding) && typeof encoding.field === 'string') {
    return encoding.field;
  }
  return undefined;
}

function readLayerField(layers: unknown, channel: Channel): string | undefined {
  if (!Array.isArray(layers)) {
    return undefined;
  }
  for (const layer of layers) {
    if (!checkIsRecord(layer)) {
      continue;
    }
    const field = readOwnChannelField(layer, channel) ?? readLayerField(layer.layer, channel);
    if (field !== undefined) {
      return field;
    }
  }
  return undefined;
}

function checkIsRecord(value: unknown): value is Spec {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
