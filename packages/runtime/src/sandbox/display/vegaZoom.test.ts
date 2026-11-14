import {expect, test} from 'vite-plus/test';

import {followVegaZoom, readVegaZoomSignals} from '#/sandbox/display/vegaZoom.ts';
import type {VegaZoomSignal, ZoomableVegaView} from '#/sandbox/display/vegaZoom.ts';

/*
 * Types.
 */

type SignalListener = (name: string, value: unknown) => void;

/*
 * Constants.
 */

const SIGNALS: readonly VegaZoomSignal[] = [
  {channel: 'x', name: 'pan_distance'},
  {channel: 'y', name: 'pan_height'}
];
const DOMAINS = {x: [0, 10], y: [0, 20]} as const;

/*
 * Tests.
 */

test('a scale-bound interval resets only its encoded channels, including fields in a layer', () => {
  expect(
    readVegaZoomSignals({
      params: [{name: 'pan', select: {type: 'interval', encodings: ['y']}, bind: 'scales'}],
      layer: [
        {
          mark: 'point',
          encoding: {
            x: {field: 'distance', type: 'quantitative'},
            y: {field: 'height', type: 'quantitative'}
          }
        }
      ]
    })
  ).toEqual([{channel: 'y', name: 'pan_height'}]);
});

test('a layered interval follows fields inherited from its enclosing view', () => {
  expect(
    readVegaZoomSignals({
      encoding: {
        x: {field: 'distance', type: 'quantitative'},
        y: {field: 'height', type: 'quantitative'}
      },
      layer: [
        {
          mark: 'point',
          params: [{name: 'pan', select: 'interval', bind: 'scales'}]
        }
      ]
    })
  ).toEqual([
    {channel: 'x', name: 'pan_distance'},
    {channel: 'y', name: 'pan_height'}
  ]);
});

test('legacy selection takes precedence over modern params in the same composed view', () => {
  expect(
    readVegaZoomSignals({
      hconcat: [
        {
          selection: {legacy: {type: 'interval', bind: 'scales'}},
          params: [{name: 'ignored', select: 'interval', bind: 'scales'}],
          mark: 'point',
          encoding: {
            x: {field: 'distance', type: 'quantitative'},
            y: {field: 'height', type: 'quantitative'}
          }
        }
      ]
    })
  ).toEqual([
    {channel: 'x', name: 'legacy_distance'},
    {channel: 'y', name: 'legacy_height'}
  ]);
});

test('reset clears both live axes, while release leaves a later view state alone', async () => {
  const names = ['pan_distance', 'pan_height'] as const;
  const view = createView(SIGNALS);
  const seen: boolean[] = [];
  const zoom = followVegaZoom(view, SIGNALS, isZoomed => seen.push(isZoomed));
  view.signal(names[0], [1, 4]);
  await view.runAsync();
  view.signal(names[1], [2, 8]);
  await view.runAsync();
  view.signal(names[0], undefined);
  await view.runAsync();
  expect(seen).toEqual([true]);
  await zoom.reset();
  expect(view.signal(names[0])).toBeUndefined();
  expect(view.signal(names[1])).toBeUndefined();
  expect(seen).toEqual([true, false]);
  zoom.release();
  zoom.release();
  view.signal(names[0], [9, 10]);
  await view.runAsync();
  await zoom.reset();
  expect(view.signal(names[0])).toEqual([9, 10]);
  expect(seen).toEqual([true, false]);
});

test('the keyboard zooms around the middle, moves by a share of what shows, and 0 goes back', async () => {
  const view = createView(SIGNALS);
  const seen: boolean[] = [];
  const zoom = followVegaZoom(view, SIGNALS, isZoomed => seen.push(isZoomed));
  const stopped: string[] = [];
  const press = (key: string, shiftKey = false): void =>
    zoom.handleKey({
      key,
      shiftKey,
      preventDefault: () => stopped.push(key),
      stopImmediatePropagation: () => undefined
    });
  press('+');
  await view.runAsync();
  expect(view.signal('pan_distance')).toEqual([1, 9]);
  expect(view.signal('pan_height')).toEqual([2, 18]);
  expect(seen).toEqual([true]);
  press('-');
  expect(view.signal('pan_distance')).toEqual([0, 10]);
  press('ArrowRight', true);
  expect(view.signal('pan_distance')).toEqual([1, 11]);
  expect(view.signal('pan_height')).toEqual([0, 20]);
  press('ArrowUp', true);
  expect(view.signal('pan_height')).toEqual([2, 22]);
  // A plain arrow stays with the hover details, which step through the marks.
  press('ArrowRight');
  expect(stopped).toEqual(['+', '-', 'ArrowRight', 'ArrowUp']);
  press('0');
  await view.runAsync();
  expect(view.signal('pan_distance')).toBeUndefined();
  expect(view.signal('pan_height')).toBeUndefined();
  expect(seen).toEqual([true, false]);
  zoom.release();
  press('+');
  expect(view.signal('pan_distance')).toBeUndefined();
});

/*
 * Helpers.
 */

/** A view whose scales draw `DOMAINS` until a zoom signal holds a narrower range, as Vega's do. */
function createView(signals: readonly VegaZoomSignal[]): ZoomableVegaView {
  const names = signals.map(signal => signal.name);
  const values = new Map<string, unknown>(names.map(name => [name, undefined]));
  const listeners = new Map<string, Set<SignalListener>>();
  return {
    scale: channel => {
      const signal = signals.find(candidate => candidate.channel === channel);
      if (signal === undefined) {
        throw new Error(`Unrecognized scale name: ${channel}`);
      }
      return {
        domain: () => (values.get(signal.name) as readonly unknown[] | undefined) ?? DOMAINS[signal.channel]
      };
    },
    signal: (name, ...next: readonly unknown[]) => {
      if (next.length > 0) {
        values.set(name, next[0]);
        return undefined;
      }
      return values.get(name);
    },
    runAsync: async () => {
      for (const [name, heard] of listeners) {
        for (const listener of heard) {
          listener(name, values.get(name));
        }
      }
    },
    addSignalListener: (name, listener) => {
      let heard = listeners.get(name);
      if (heard === undefined) {
        heard = new Set();
        listeners.set(name, heard);
      }
      heard.add(listener);
    },
    removeSignalListener: (name, listener) => {
      listeners.get(name)?.delete(listener);
    }
  };
}
