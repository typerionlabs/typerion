/*
 * Matplotlib redraws its retained figure at new limits, so gestures send axis ranges rather than
 * transforming the old SVG and leaving its details behind.
 */

import {PRESS_SLOP} from '#/sandbox/display/chartPicking.ts';
import {computeZoomedRange} from '#/sandbox/display/zoomRange.ts';
import {computeWheelHint, GESTURE_HINT_CSS} from '#/sandbox/gestureHint.ts';
import type {ChartLimits, ChartRedraw} from '#/schemas/displays.ts';

/*
 * Types.
 */

type Channel = 'x' | 'y';
type ZoomState = {
  isReleased: boolean;
  ranges: Map<Channel, readonly [number, number]>;
  timer: ReturnType<typeof setTimeout> | undefined;
  pinch: Pinch | undefined;
  pan: Pan | undefined;
  press: {x: number; y: number; isHinted: boolean} | undefined;
};

type GestureContext = {
  readonly state: ZoomState;
  readonly plotBox: () => DOMRect;
  readonly fractionsAt: (x: number, y: number) => {readonly x: number; readonly y: number};
  readonly zoomAround: (
    from: ReadonlyMap<Channel, readonly [number, number]>,
    scale: number,
    fractions: {readonly x: number; readonly y: number},
    shift?: {readonly x: number; readonly y: number}
  ) => void;
};

/** Where a two-finger gesture started: the axes' ranges, its point on the plot, and how far apart. */
type Pinch = {
  readonly ranges: ReadonlyMap<Channel, readonly [number, number]>;
  readonly fractions: {readonly x: number; readonly y: number};
  readonly spread: number;
  readonly x: number;
  readonly y: number;
};

/** Where a mouse drag that pans started, and the axes' ranges then. */
type Pan = {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly ranges: ReadonlyMap<Channel, readonly [number, number]>;
};

/*
 * Constants.
 */

/** How far one press of the plus or minus key zooms. */
const KEY_ZOOM = 1.25;

/** How far Shift and an arrow pan, as a share of the axis's span. */
const KEY_PAN = 0.1;
const CENTER = {x: 0.5, y: 0.5};
const NO_SHIFT = {x: 0, y: 0};
const KEY_SHIFTS: Readonly<Record<string, {x: number; y: number}>> = {
  ArrowLeft: {x: -KEY_PAN, y: 0},
  ArrowRight: {x: KEY_PAN, y: 0},
  ArrowUp: {x: 0, y: KEY_PAN},
  ArrowDown: {x: 0, y: -KEY_PAN}
};

/** How long the gestures pause before the figure is drawn again, so a quick run of them draws once. */
const SETTLE_MS = 60;

const TWO_FINGER_HINT = 'Use two fingers to move the chart';
const WHEEL_ZOOM_PER_PIXEL = 0.01;

const ZOOM_CSS = '[data-zoom] { touch-action: pan-x pan-y; }';

/*
 * Helpers.
 */

/**
 * Lets the reader zoom and pan the figure in `root` by the page's rules, along `zoom`'s axes, and sends
 * each new set of limits to `onLimits`, or `undefined` to go back. `showHint` tells the reader how
 * when they try a gesture the page keeps. `isPicked` says a plain drag picks, so panning needs Ctrl
 * or ⌘.
 * @sideEffect Adds a stylesheet and listeners to the frame. Returns how to reset the zoom, and their
 * removal.
 */
export function attachSvgZoom(
  root: HTMLElement,
  zoom: ChartRedraw['zoom'],
  {
    showHint,
    onLimits,
    isPicked
  }: {
    readonly showHint: (text: string) => void;
    readonly onLimits: (limits: ChartLimits | undefined) => void | Promise<unknown>;
    readonly isPicked: boolean;
  }
): {
  readonly reset: () => void | Promise<unknown>;
  readonly release: () => void;
  readonly checkHasPendingGesture: () => boolean;
} {
  const owner = root.ownerDocument;
  const previousZoom = root.getAttribute('data-zoom');
  const style = owner.createElement('style');
  style.textContent = `${ZOOM_CSS}\n${GESTURE_HINT_CSS}`;
  owner.head.append(style);
  root.dataset.zoom = '';
  const context = createZoomModel(root, zoom, onLimits);
  const {state} = context;

  const handleReset = (): void | Promise<unknown> => {
    if (state.isReleased) {
      return;
    }
    clearTimeout(state.timer);
    state.timer = undefined;
    state.pan = undefined;
    state.pinch = undefined;
    state.press = undefined;
    return onLimits(undefined);
  };

  const releaseListeners = listenForZoomGestures(root, context, {showHint, isPicked, handleReset});
  return {
    reset: handleReset,
    checkHasPendingGesture: () => state.timer !== undefined,
    release: () => {
      if (state.isReleased) {
        return;
      }
      state.isReleased = true;
      clearTimeout(state.timer);
      releaseListeners();
      if (previousZoom === null) {
        root.removeAttribute('data-zoom');
      } else {
        root.setAttribute('data-zoom', previousZoom);
      }
      style.remove();
    }
  };
}

/** @sideEffect Installs cooperative gestures until the returned removal. */
function listenForZoomGestures(
  root: HTMLElement,
  context: GestureContext,
  options: {
    readonly showHint: (text: string) => void;
    readonly isPicked: boolean;
    readonly handleReset: () => void | Promise<unknown>;
  }
): () => void {
  const {showHint, isPicked, handleReset} = options;
  const view = root.ownerDocument.defaultView;
  const {state, fractionsAt, zoomAround} = context;

  const handleWheel = (event: WheelEvent): void => {
    if (!event.ctrlKey && !event.metaKey) {
      showHint(computeWheelHint('chart'));
      return;
    }
    event.preventDefault();
    zoomAround(
      state.ranges,
      Math.exp(-event.deltaY * WHEEL_ZOOM_PER_PIXEL),
      fractionsAt(event.clientX, event.clientY)
    );
  };

  const {handleTouchStart, handleTouchMove, handleTouchEnd} = createTouchHandlers(context, showHint);
  const {handlePointerDown, handlePointerMove, handlePointerUp} = createPointerHandlers(context, isPicked);

  const handleKey = (event: KeyboardEvent): void => {
    const center = CENTER;
    if (event.key === '+' || event.key === '=') {
      zoomAround(state.ranges, KEY_ZOOM, center);
    } else if (event.key === '-') {
      zoomAround(state.ranges, 1 / KEY_ZOOM, center);
    } else if (event.key === '0') {
      void handleReset();
    } else if (event.shiftKey && event.key.startsWith('Arrow')) {
      zoomAround(state.ranges, 1, center, KEY_SHIFTS[event.key]);
    } else {
      return;
    }
    // The hover details' own arrows step through the marks, so a zoom's keys stop here.
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  root.addEventListener('wheel', handleWheel, {passive: false});
  root.addEventListener('touchstart', handleTouchStart, {passive: false, capture: true});
  root.addEventListener('touchmove', handleTouchMove, {passive: false, capture: true});
  root.addEventListener('touchend', handleTouchEnd, {capture: true});
  root.addEventListener('touchcancel', handleTouchEnd, {capture: true});
  root.addEventListener('pointerdown', handlePointerDown, {capture: true});
  view?.addEventListener('pointermove', handlePointerMove);
  view?.addEventListener('pointerup', handlePointerUp);
  view?.addEventListener('pointercancel', handlePointerUp);
  root.addEventListener('keydown', handleKey, {capture: true});
  return () => {
    root.removeEventListener('wheel', handleWheel);
    root.removeEventListener('touchstart', handleTouchStart, {capture: true});
    root.removeEventListener('touchmove', handleTouchMove, {capture: true});
    root.removeEventListener('touchend', handleTouchEnd, {capture: true});
    root.removeEventListener('touchcancel', handleTouchEnd, {capture: true});
    root.removeEventListener('pointerdown', handlePointerDown, {capture: true});
    view?.removeEventListener('pointermove', handlePointerMove);
    view?.removeEventListener('pointerup', handlePointerUp);
    view?.removeEventListener('pointercancel', handlePointerUp);
    root.removeEventListener('keydown', handleKey, {capture: true});
  };
}

function createZoomModel(
  root: HTMLElement,
  zoom: ChartRedraw['zoom'],
  onLimits: (limits: ChartLimits | undefined) => void | Promise<unknown>
): GestureContext {
  const channels = (['x', 'y'] as const).filter(channel => zoom[channel] !== undefined);
  // The ranges the reader has moved to, in each axis's own space, a log axis's in powers of ten, and
  // the pending draw, so the next gesture starts from where the last left off.
  const state: ZoomState = {
    isReleased: false,
    ranges: new Map(
      channels.flatMap(channel => {
        const axis = zoom[channel];
        return axis === undefined
          ? []
          : [[channel, [warp(axis.scale, axis.domain[0]), warp(axis.scale, axis.domain[1])]] as const];
      })
    ),
    timer: undefined,
    pinch: undefined,
    pan: undefined,
    press: undefined
  };

  const plotBox = (): DOMRect => {
    const matrix = root.querySelector('svg')?.getScreenCTM();
    const at = (x: number, y: number): DOMPoint =>
      matrix === null || matrix === undefined
        ? new DOMPoint(x, y)
        : new DOMPoint(x, y).matrixTransform(matrix);
    const start = at(zoom.box.left, zoom.box.top);
    const end = at(zoom.box.left + zoom.box.width, zoom.box.top + zoom.box.height);
    return new DOMRect(start.x, start.y, end.x - start.x, end.y - start.y);
  };

  const send = (): void => {
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.timer = undefined;
      if (state.isReleased) {
        return;
      }
      const limits = Object.fromEntries(
        [...state.ranges].map(([channel, range]) => {
          const scale = zoom[channel]?.scale ?? 'linear';
          return [channel, [unwarp(scale, range[0]), unwarp(scale, range[1])]];
        })
      ) as ChartLimits;
      void onLimits(limits);
    }, SETTLE_MS);
  };

  const move = (ranges: Map<Channel, readonly [number, number]>): void => {
    state.ranges = ranges;
    send();
  };

  /** Zooms by `scale` around a point given as fractions of the plot, from its left and its foot. */
  const zoomAround = (
    from: ReadonlyMap<Channel, readonly [number, number]>,
    scale: number,
    fractions: {readonly x: number; readonly y: number},
    shift = NO_SHIFT
  ): void => {
    const ranges = new Map<Channel, readonly [number, number]>();
    for (const [channel, range] of from) {
      ranges.set(
        channel,
        computeZoomedRange(
          range,
          channel === 'x' ? fractions.x : fractions.y,
          scale,
          channel === 'x' ? shift.x : shift.y
        )
      );
    }
    move(ranges);
  };

  const fractionsAt = (x: number, y: number): {readonly x: number; readonly y: number} => {
    const box = plotBox();
    return {x: (x - box.left) / box.width, y: (box.bottom - y) / box.height};
  };
  return {state, plotBox, fractionsAt, zoomAround};
}

function createTouchHandlers(
  {state, plotBox, fractionsAt, zoomAround}: GestureContext,
  showHint: (text: string) => void
) {
  const handleTouchStart = (event: TouchEvent): void => {
    if (event.touches.length === 2) {
      const [first, second] = [event.touches[0], event.touches[1]];
      const x = (first.clientX + second.clientX) / 2;
      const y = (first.clientY + second.clientY) / 2;
      state.press = undefined;
      const spread = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
      if (spread === 0) {
        state.pinch = undefined;
        return;
      }
      state.pinch = {
        ranges: new Map(state.ranges),
        fractions: fractionsAt(x, y),
        spread,
        x,
        y
      };
      event.preventDefault();
      return;
    }
    if (event.touches.length === 1) {
      state.press = {x: event.touches[0].clientX, y: event.touches[0].clientY, isHinted: false};
    }
    if (event.touches.length > 2) {
      state.pinch = undefined;
      state.press = undefined;
    }
  };

  const handleTouchMove = (event: TouchEvent): void => {
    const pinch = state.pinch;
    if (pinch !== undefined && event.touches.length === 2) {
      event.preventDefault();
      const [first, second] = [event.touches[0], event.touches[1]];
      const box = plotBox();
      const scale = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY) / pinch.spread;
      if (scale === 0) {
        return;
      }
      const x = (first.clientX + second.clientX) / 2;
      const y = (first.clientY + second.clientY) / 2;
      // The fingers' midpoint carries the figure with it as they move together.
      zoomAround(pinch.ranges, scale, pinch.fractions, {
        x: -(x - pinch.x) / box.width,
        y: (y - pinch.y) / box.height
      });
      return;
    }
    // One finger scrolls the page. A drag across the figure is told how to move it instead, once.
    const press = state.press;
    const touch = event.touches[0];
    if (
      press !== undefined &&
      touch !== undefined &&
      !press.isHinted &&
      Math.hypot(touch.clientX - press.x, touch.clientY - press.y) > PRESS_SLOP
    ) {
      press.isHinted = true;
      showHint(TWO_FINGER_HINT);
    }
  };

  const handleTouchEnd = (event: TouchEvent): void => {
    if (event.type === 'touchcancel' || event.touches.length < 2) {
      state.pinch = undefined;
    }
    if (event.type === 'touchcancel' || event.touches.length === 0) {
      state.press = undefined;
    }
  };
  return {handleTouchStart, handleTouchMove, handleTouchEnd};
}

function createPointerHandlers({state, plotBox, zoomAround}: GestureContext, isPicked: boolean) {
  // A mouse drag pans, with Ctrl or ⌘ where a plain drag picks. The pick's own listeners see the
  // pointer first only without them, so a pan never picks.
  const handlePointerDown = (event: PointerEvent): void => {
    if (!checkCanStartPan(event, isPicked) || !checkIsInsidePlot(plotBox(), event)) {
      return;
    }
    event.stopPropagation();
    state.pan = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      ranges: new Map(state.ranges)
    };
  };

  const handlePointerMove = (event: PointerEvent): void => {
    const pan = state.pan;
    if (pan?.pointerId !== event.pointerId) {
      return;
    }
    const box = plotBox();
    zoomAround(
      pan.ranges,
      1,
      {x: 0, y: 0},
      {x: -(event.clientX - pan.x) / box.width, y: (event.clientY - pan.y) / box.height}
    );
  };

  const handlePointerUp = (event: PointerEvent): void => {
    if (state.pan?.pointerId === event.pointerId) {
      state.pan = undefined;
    }
  };
  return {handlePointerDown, handlePointerMove, handlePointerUp};
}

function checkCanStartPan(event: PointerEvent, isPicked: boolean): boolean {
  if (event.pointerType !== 'mouse' || event.button !== 0) {
    return false;
  }
  return !isPicked || event.ctrlKey || event.metaKey;
}

function checkIsInsidePlot(box: DOMRect, point: {clientX: number; clientY: number}): boolean {
  return (
    point.clientX >= box.left &&
    point.clientX <= box.right &&
    point.clientY >= box.top &&
    point.clientY <= box.bottom
  );
}

/** A value in its axis's own space: a log axis's as its power of ten. */
function warp(scale: 'linear' | 'log', value: number): number {
  return scale === 'log' ? Math.log10(value) : value;
}

function unwarp(scale: 'linear' | 'log', value: number): number {
  return scale === 'log' ? 10 ** value : value;
}
