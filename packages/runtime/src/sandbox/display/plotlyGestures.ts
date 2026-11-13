/*
 * Cooperative gestures on a Plotly chart, as a map in a page takes them. One finger scrolls the page,
 * two fingers zoom and pan the chart, and a long press starts the chart's lasso or box. With a mouse,
 * a plain wheel scrolls the page, and Ctrl or ⌘ with the wheel zooms the chart, as a trackpad's pinch
 * arrives. A reader who picks a mode in Plotly's mode bar gets that mode under one finger.
 */

import {LONG_PRESS_MS, PRESS_SLOP} from '#/sandbox/display/chartPicking.ts';
import {computeWheelHint} from '#/sandbox/gestureHint.ts';

/*
 * Types.
 */

type Eye = {readonly x: number; readonly y: number; readonly z: number};

/** The plot plotly.js drew into, with the layout it drew. */
export type PlotlyElement = HTMLElement & {
  readonly _fullLayout: Readonly<Record<string, unknown>> & {
    readonly dragmode: unknown;
    readonly _plots?: Readonly<
      Record<
        string,
        {
          readonly [key in 'xaxis' | 'yaxis']: {
            readonly range: readonly [unknown, unknown];
            readonly fixedrange?: boolean;
            readonly _name: string;
            readonly _offset: number;
            readonly _length: number;
            readonly r2l: (value: unknown) => number;
            readonly l2r: (value: number) => unknown;
          };
        }
      >
    >;
  };
};

type PlotlyAxis = NonNullable<PlotlyElement['_fullLayout']['_plots']>[string]['xaxis'];

export type PlotlyRelayout = (
  plot: HTMLElement,
  update: Readonly<Record<string, unknown>>
) => Promise<unknown>;

/** What a zoom starts from: the subplot under the gesture and its ranges, or a 3D scene's camera. */
type ZoomStart =
  | {
      readonly kind: 'axes';
      readonly axes: readonly {readonly axis: PlotlyAxis; readonly range: readonly [number, number]}[];
      readonly fractions: {readonly x: number; readonly y: number};
    }
  | {readonly kind: 'scene'; readonly name: string; readonly eye: Eye};

type Pinch = {
  readonly zoom: ZoomStart;
  readonly distance: number;
  readonly x: number;
  readonly y: number;
};

type Press = {
  readonly x: number;
  readonly y: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  isBrushing: boolean;
  isStarted: boolean;
  isHinted: boolean;
};

/** The two modes a long press brushes with: Plotly's box select and its lasso. */
export type BrushMode = 'select' | 'lasso';

/*
 * Constants.
 */

const TWO_FINGER_HINT = 'Use two fingers to move the chart';
const WHEEL_ZOOM_PER_PIXEL = 0.01;

/** How far a two-finger sideways drag turns a 3D scene: half a turn across the chart's width. */
const SCENE_TURN_PER_WIDTH = Math.PI;

const SCENE_PATTERN = /^scene\d*$/;

/*
 * Helpers.
 */

/**
 * Takes the plot's touches and wheel by the page's rules. `showHint` shows the reader how to move the
 * chart when they try a gesture the page keeps.
 * @sideEffect Listens on the plot, relays its layout, and dispatches mouse events to plotly.js.
 */
export function attachPlotlyGestures(
  plot: PlotlyElement,
  relayout: PlotlyRelayout,
  brush: BrushMode,
  showHint: (text: string) => void
): () => void {
  // The gesture under way, and the relayout waiting for the next frame, one a frame, of its latest place.
  const state: {
    pinch: Pinch | undefined;
    press: Press | undefined;
    pending: Readonly<Record<string, unknown>> | undefined;
    frame: number | undefined;
  } = {pinch: undefined, press: undefined, pending: undefined, frame: undefined};

  const flush = (): void => {
    state.frame = undefined;
    const update = state.pending;
    state.pending = undefined;
    if (update !== undefined) {
      void relayout(plot, update);
    }
  };
  const schedule = (update: Readonly<Record<string, unknown>>): void => {
    if (state.pending === undefined) {
      state.frame = requestAnimationFrame(flush);
    }
    state.pending = update;
  };

  const cancelPress = (): void => {
    clearTimeout(state.press?.timer);
    state.press = undefined;
  };

  const startBrush = async (current: Press): Promise<void> => {
    current.isBrushing = true;
    await relayout(plot, {dragmode: brush});
    if (state.press !== current) {
      return;
    }
    // plotly.js starts a brush from a mouse press on its drag layer, and follows the mouse on the
    // document, so the finger's path is sent on as a mouse's.
    const target = plot.ownerDocument.elementFromPoint(current.x, current.y);
    if (target !== null) {
      current.isStarted = true;
      target.dispatchEvent(toMouse('mousedown', current.x, current.y));
    }
  };

  const endBrush = (press: Press, x: number, y: number): void => {
    if (press.isStarted) {
      plot.ownerDocument.dispatchEvent(toMouse('mouseup', x, y));
    }
    void relayout(plot, {dragmode: false});
  };

  // Two fingers are the gestures' own, and so is one over a 3D scene the reader hasn't put in a mode,
  // whose camera would otherwise take the page's scroll. plotly.js never sees those touches, so it
  // can't read two fingers as a double tap, which resets the zoom.
  const stopOwnTouch = (event: TouchEvent): void => {
    if (event.touches.length >= 2 || state.pinch !== undefined || checkIsResting3d(plot)) {
      event.stopPropagation();
    }
  };

  const startPinch = (event: TouchEvent): void => {
    if (state.press?.isBrushing) {
      endBrush(state.press, state.press.x, state.press.y);
    }
    cancelPress();
    state.pinch = undefined;
    const center = midpoint(event.touches);
    const zoom = readZoomStart(plot, center);
    if (zoom !== undefined) {
      state.pinch = {zoom, distance: spread(event.touches), ...center};
      event.preventDefault();
    }
  };

  const movePress = (event: TouchEvent, press: Press, touch: Touch): void => {
    if (press.isBrushing) {
      event.preventDefault();
      if (press.isStarted) {
        plot.ownerDocument.dispatchEvent(toMouse('mousemove', touch.clientX, touch.clientY));
      }
      return;
    }
    if (Math.hypot(touch.clientX - press.x, touch.clientY - press.y) > PRESS_SLOP) {
      clearTimeout(press.timer);
      if (!press.isHinted) {
        press.isHinted = true;
        showHint(TWO_FINGER_HINT);
      }
    }
  };

  const finishPress = (event: TouchEvent, press: Press): void => {
    if (press.isBrushing) {
      const touch = event.changedTouches[0];
      endBrush(press, touch?.clientX ?? press.x, touch?.clientY ?? press.y);
    }
    cancelPress();
  };

  const handleTouchStart = (event: TouchEvent): void => {
    stopOwnTouch(event);
    if (event.touches.length === 2) {
      startPinch(event);
      return;
    }
    // A mode the reader picked in the mode bar takes one finger as Plotly's own, and a chart with no
    // flat plot, such as a 3D scene, has no box or lasso to brush with.
    const hasFlatPlot = Object.keys(plot._fullLayout._plots ?? {}).length > 0;
    if (event.touches.length !== 1 || plot._fullLayout.dragmode !== false || !hasFlatPlot) {
      return;
    }
    // Reserve the resting touch so only the synthetic drag installs Plotly's `mouseup` handler.
    event.stopPropagation();
    const touch = event.touches[0];
    const current: Press = {
      x: touch.clientX,
      y: touch.clientY,
      timer: undefined,
      isBrushing: false,
      isStarted: false,
      isHinted: false
    };
    current.timer = setTimeout(() => void startBrush(current), LONG_PRESS_MS);
    state.press = current;
  };

  const handleTouchMove = (event: TouchEvent): void => {
    stopOwnTouch(event);
    if (state.pinch !== undefined && event.touches.length === 2) {
      event.preventDefault();
      schedule(computePinchUpdate(state.pinch, event.touches, plot));
      return;
    }
    const touch = event.touches[0];
    if (state.press === undefined || touch === undefined) {
      return;
    }
    movePress(event, state.press, touch);
  };

  const handleTouchEnd = (event: TouchEvent): void => {
    stopOwnTouch(event);
    if (event.touches.length < 2) {
      state.pinch = undefined;
    }
    if (event.touches.length > 0 || state.press === undefined) {
      return;
    }
    finishPress(event, state.press);
  };

  // The wheel is the page's or the gestures', never plotly.js's, whose 3D camera would take a plain
  // wheel from the page.
  const handleWheel = (event: WheelEvent): void => {
    event.stopPropagation();
    if (!event.ctrlKey && !event.metaKey) {
      showHint(computeWheelHint('chart'));
      return;
    }
    const zoom = readZoomStart(plot, {x: event.clientX, y: event.clientY});
    if (zoom === undefined) {
      return;
    }
    event.preventDefault();
    schedule(computeZoomUpdate(zoom, Math.exp(-event.deltaY * WHEEL_ZOOM_PER_PIXEL), {x: 0, y: 0}));
  };

  plot.addEventListener('touchstart', handleTouchStart, {passive: false, capture: true});
  plot.addEventListener('touchmove', handleTouchMove, {passive: false, capture: true});
  plot.addEventListener('touchend', handleTouchEnd, {capture: true});
  plot.addEventListener('touchcancel', handleTouchEnd, {capture: true});
  plot.addEventListener('wheel', handleWheel, {passive: false, capture: true});
  return () => {
    if (state.press?.isBrushing) {
      endBrush(state.press, state.press.x, state.press.y);
    }
    cancelPress();
    if (state.frame !== undefined) {
      cancelAnimationFrame(state.frame);
      state.pending = undefined;
    }
    plot.removeEventListener('touchstart', handleTouchStart, {capture: true});
    plot.removeEventListener('touchmove', handleTouchMove, {capture: true});
    plot.removeEventListener('touchend', handleTouchEnd, {capture: true});
    plot.removeEventListener('touchcancel', handleTouchEnd, {capture: true});
    plot.removeEventListener('wheel', handleWheel, {capture: true});
  };
}

/**
 * Where a zoom at the point starts: the zoomable axes of the subplot under it, where the point sits
 * along each, or else the figure's first 3D scene. Undefined over a chart that doesn't zoom there.
 */
function readZoomStart(
  plot: PlotlyElement,
  point: {readonly x: number; readonly y: number}
): ZoomStart | undefined {
  const box = plot.getBoundingClientRect();
  const x = point.x - box.left;
  const y = point.y - box.top;
  const subplot = Object.values(plot._fullLayout._plots ?? {}).find(
    ({xaxis, yaxis}) =>
      x >= xaxis._offset &&
      x <= xaxis._offset + xaxis._length &&
      y >= yaxis._offset &&
      y <= yaxis._offset + yaxis._length
  );
  if (subplot !== undefined) {
    const axes = [subplot.xaxis, subplot.yaxis]
      .filter(axis => axis.fixedrange !== true)
      .map(axis => ({axis, range: [axis.r2l(axis.range[0]), axis.r2l(axis.range[1])] as const}));
    if (axes.length === 0) {
      return undefined;
    }
    return {
      kind: 'axes',
      axes,
      fractions: {
        x: (x - subplot.xaxis._offset) / subplot.xaxis._length,
        y: 1 - (y - subplot.yaxis._offset) / subplot.yaxis._length
      }
    };
  }
  const name = Object.keys(plot._fullLayout).find(key => SCENE_PATTERN.test(key));
  if (name === undefined) {
    return undefined;
  }
  const scene = plot._fullLayout[name] as {readonly camera?: {readonly eye?: Eye}};
  const eye = scene?.camera?.eye;
  if (eye === undefined) {
    return undefined;
  }
  return {kind: 'scene', name, eye};
}

/** The layout update for two fingers that have spread and moved since the pinch began. */
function computePinchUpdate(
  pinch: Pinch,
  touches: TouchList,
  plot: PlotlyElement
): Readonly<Record<string, unknown>> {
  const scale = spread(touches) / pinch.distance;
  const center = midpoint(touches);
  const width = plot.getBoundingClientRect().width;
  return computeZoomUpdate(pinch.zoom, scale, {x: center.x - pinch.x, y: center.y - pinch.y}, width);
}

/**
 * The layout update that zooms by `scale` from where the gesture started and moves by `moved`, in CSS
 * pixels: each axis's new range, or a scene's camera, nearer and turned.
 */
function computeZoomUpdate(
  zoom: ZoomStart,
  scale: number,
  moved: {readonly x: number; readonly y: number},
  width = 1
): Readonly<Record<string, unknown>> {
  if (zoom.kind === 'scene') {
    const turn = (-moved.x / width) * SCENE_TURN_PER_WIDTH;
    const {x, y, z} = zoom.eye;
    const eye = {
      x: (x * Math.cos(turn) - y * Math.sin(turn)) / scale,
      y: (x * Math.sin(turn) + y * Math.cos(turn)) / scale,
      z: z / scale
    };
    return {[`${zoom.name}.camera.eye`]: eye};
  }
  return Object.fromEntries(
    zoom.axes.map(({axis, range}) => {
      const isX = axis._name.startsWith('x');
      // The chart follows the fingers, so its range moves the other way: toward the low end for a
      // move right or up.
      const followed = isX ? moved.x / axis._length : -moved.y / axis._length;
      const fraction = isX ? zoom.fractions.x : zoom.fractions.y;
      const zoomed = computeZoomedRange(range, fraction, scale, -followed);
      return [`${axis._name}.range`, zoomed.map(value => axis.l2r(value))];
    })
  );
}

/** Whether the figure is a 3D scene in no drag mode, whose camera would take a finger from the page. */
function checkIsResting3d(plot: PlotlyElement): boolean {
  return Object.entries(plot._fullLayout).some(
    ([key, scene]) => SCENE_PATTERN.test(key) && (scene as {readonly dragmode?: unknown}).dragmode === false
  );
}

function spread(touches: TouchList): number {
  return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
}

function midpoint(touches: TouchList): {readonly x: number; readonly y: number} {
  return {x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2};
}

function toMouse(type: 'mousedown' | 'mousemove' | 'mouseup', x: number, y: number): MouseEvent {
  return new MouseEvent(type, {
    clientX: x,
    clientY: y,
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: 1,
    view: window
  });
}

/** Zooms a linearized range around a fraction, then shifts by a fraction of its new width. */
function computeZoomedRange(
  range: readonly [number, number],
  fraction: number,
  scale: number,
  shift: number
): [number, number] {
  const width = (range[1] - range[0]) / scale;
  const anchor = range[0] + fraction * (range[1] - range[0]);
  const start = anchor - fraction * width + shift * width;
  return [start, start + width];
}
