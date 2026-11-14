import type {PlotlyRelayout} from '#/sandbox/display/plotlyGestures.ts';
import type {PlottedElement} from '#/sandbox/display/plotlyPicking.ts';

/*
 * Types.
 */

type Vector = {readonly x: number; readonly y: number; readonly z: number};
type Camera = {
  readonly center: Vector;
  readonly eye: Vector;
  readonly up: Vector;
  readonly projection: {readonly type: string};
};
type Place =
  | {readonly kind: 'axis'; readonly range: readonly unknown[]}
  | {readonly kind: 'scene'; readonly camera: Camera};
type Places = ReadonlyMap<string, Place>;

/*
 * Constants.
 */

const AXIS_ATTRIBUTE = /^[xy]axis\d*$/;
const SCENE_ATTRIBUTE = /^scene\d*$/;
/** Only axis or camera movement changes the reader's zoom, not selection or a layout resize. */
const ZOOM_KEY = /^(?:[xy]axis\d*\.(?:range|autorange)|scene\d*\.camera)/;

/*
 * Helpers.
 */

/**
 * Keeps the drawn view as the reset destination. A resize before a reader zooms may move it.
 * @sideEffect Observes native relayouts and resets through the same owned plot until release.
 */
export function followPlotlyZoom(
  plot: PlottedElement,
  relayout: PlotlyRelayout,
  onZoom: (isZoomed: boolean) => void
): {readonly reset: () => void | Promise<unknown>; readonly release: () => void} {
  const state = {drawn: readZoomPlaces(plot._fullLayout), isZoomed: false, isReleased: false};
  const follow = (update: Readonly<Record<string, unknown>> | undefined): void => {
    if (state.isReleased) {
      return;
    }
    if (!Object.keys(update ?? {}).some(key => ZOOM_KEY.test(key))) {
      if (!state.isZoomed) {
        state.drawn = readZoomPlaces(plot._fullLayout);
      }
      return;
    }
    const next = !checkHaveSamePlaces(readZoomPlaces(plot._fullLayout), state.drawn);
    if (next !== state.isZoomed) {
      state.isZoomed = next;
      onZoom(next);
    }
  };
  plot.on('plotly_relayout', follow);
  return {
    reset: () => {
      if (!state.isReleased) {
        return relayout(plot, computeResetUpdate(state.drawn));
      }
    },
    release: () => {
      if (state.isReleased) {
        return;
      }
      state.isReleased = true;
      plot.removeListener('plotly_relayout', follow);
    }
  };
}

/** Plotly mutates these places in later relayouts, so the reset view keeps its own snapshot. */
function readZoomPlaces(layout: Readonly<Record<string, unknown>>): Places {
  const places = new Map<string, Place>();
  for (const [name, value] of Object.entries(layout)) {
    if (typeof value !== 'object' || value === null) {
      continue;
    }
    const part = value as {readonly range?: readonly unknown[]; readonly camera?: Camera};
    if (AXIS_ATTRIBUTE.test(name) && Array.isArray(part.range)) {
      places.set(name, {kind: 'axis', range: [...part.range]});
    } else if (SCENE_ATTRIBUTE.test(name) && part.camera !== undefined) {
      places.set(name, {kind: 'scene', camera: structuredClone(part.camera)});
    }
  }
  return places;
}

function computeResetUpdate(places: Places): Readonly<Record<string, unknown>> {
  const update: Record<string, unknown> = {};
  for (const [name, place] of places) {
    if (place.kind === 'axis') {
      update[`${name}.range`] = [...place.range];
    } else {
      update[`${name}.camera`] = structuredClone(place.camera);
    }
  }
  return update;
}

function checkHaveSamePlaces(before: Places, after: Places): boolean {
  if (before.size !== after.size) {
    return false;
  }
  for (const [name, place] of before) {
    const other = after.get(name);
    if (other === undefined || !checkIsSamePlace(place, other)) {
      return false;
    }
  }
  return true;
}

function checkIsSamePlace(before: Place, after: Place): boolean {
  if (before.kind === 'axis') {
    return after.kind === 'axis' && checkHaveSameRange(before.range, after.range);
  }
  return after.kind === 'scene' && checkIsSameCamera(before.camera, after.camera);
}

function checkHaveSameRange(before: readonly unknown[], after: readonly unknown[]): boolean {
  return before.length === after.length && before.every((value, index) => Object.is(value, after[index]));
}

function checkIsSameCamera(before: Camera, after: Camera): boolean {
  return (
    checkIsSameVector(before.eye, after.eye) &&
    checkIsSameVector(before.center, after.center) &&
    checkIsSameVector(before.up, after.up) &&
    before.projection.type === after.projection.type
  );
}

function checkIsSameVector(before: Vector, after: Vector): boolean {
  return before.x === after.x && before.y === after.y && before.z === after.z;
}
