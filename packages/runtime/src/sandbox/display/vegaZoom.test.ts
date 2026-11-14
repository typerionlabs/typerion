import {expect, test} from 'vite-plus/test';

import {followVegaZoom, readVegaZoomSignals} from '#/sandbox/display/vegaZoom.ts';
import type {ZoomableVegaView} from '#/sandbox/display/vegaZoom.ts';

/*
 * Types.
 */

type SignalListener = (name: string, value: unknown) => void;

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
  ).toEqual(['pan_height']);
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
  ).toEqual(['pan_distance', 'pan_height']);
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
  ).toEqual(['legacy_distance', 'legacy_height']);
});

test('reset clears both live axes, while release leaves a later view state alone', async () => {
  const names = ['pan_distance', 'pan_height'] as const;
  const view = createView(names);
  const seen: boolean[] = [];
  const zoom = followVegaZoom(view, names, isZoomed => seen.push(isZoomed));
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

/*
 * Helpers.
 */

function createView(names: readonly string[]): ZoomableVegaView {
  const values = new Map<string, unknown>(names.map(name => [name, undefined]));
  const listeners = new Map<string, Set<SignalListener>>();
  return {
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
