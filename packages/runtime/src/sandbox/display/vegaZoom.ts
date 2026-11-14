/*
 * A scale-bound Vega interval owns its zoom signals. Reset clears those same signals, rather than
 * replacing the chart or guessing a domain from the drawn marks.
 */

/*
 * Types.
 */

type Spec = Record<string, unknown>;
type Channel = 'x' | 'y';
type BoundInterval = {
  readonly name: string;
  readonly select: Spec;
};

export type ZoomableVegaView = {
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

/*
 * Helpers.
 */

/** The first scale-bound interval's field signals, including legacy selection precedence. */
export function readVegaZoomSignals(spec: Record<string, unknown>): readonly string[] | undefined {
  return readSignalsInView(spec, undefined, undefined);
}

/** @sideEffect Follows the actual Vega signals until release and resets through the same view. */
export function followVegaZoom(
  view: ZoomableVegaView,
  signals: readonly string[],
  onZoom: (isZoomed: boolean) => void
): {readonly reset: () => void | Promise<unknown>; readonly release: () => void} {
  let isZoomed = false;
  let isReleased = false;
  const follow = (): void => {
    if (isReleased) {
      return;
    }
    const next = signals.some(name => {
      const value = view.signal(name);
      return Array.isArray(value) && value.length > 0;
    });
    if (next !== isZoomed) {
      isZoomed = next;
      onZoom(next);
    }
  };
  for (const name of signals) {
    view.addSignalListener(name, follow);
  }
  return {
    reset: () => {
      if (isReleased) {
        return;
      }
      for (const name of signals) {
        view.signal(name, undefined);
      }
      return view.runAsync();
    },
    release: () => {
      if (isReleased) {
        return;
      }
      isReleased = true;
      for (const name of signals) {
        view.removeSignalListener(name, follow);
      }
    }
  };
}

function readSignalsInView(
  spec: Spec,
  inheritedX: string | undefined,
  inheritedY: string | undefined
): readonly string[] | undefined {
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
): readonly string[] {
  const encodings = Array.isArray(bound.select.encodings) ? bound.select.encodings : CHANNELS;
  const signals: string[] = [];
  for (const channel of CHANNELS) {
    if (!encodings.includes(channel)) {
      continue;
    }
    const field = channel === 'x' ? x : y;
    if (field !== undefined) {
      signals.push(`${bound.name}_${field}`);
    }
  }
  return signals;
}

function readComposedSignals(
  spec: Spec,
  x: string | undefined,
  y: string | undefined
): readonly string[] | undefined {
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
): readonly string[] | undefined {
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
