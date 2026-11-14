import {expect, test} from 'vite-plus/test';

import type {PlotlyRelayout} from '#/sandbox/display/plotlyGestures.ts';
import type {PlottedElement} from '#/sandbox/display/plotlyPicking.ts';
import {followPlotlyZoom} from '#/sandbox/display/plotlyZoom.ts';

/*
 * Types.
 */

type Update = Readonly<Record<string, unknown>>;
type Listener = (update: Update) => void;

/*
 * Tests.
 */

test('reset returns to the resized drawing, while a released owner cannot change a later view', async () => {
  const axis = {range: [0, 10]};
  const fixture = createPlot({xaxis: axis});
  const seen: boolean[] = [];
  const zoom = followPlotlyZoom(fixture.plot, fixture.relayout, isZoomed => seen.push(isZoomed));
  axis.range = [0, 20];
  fixture.emit({width: 400});
  expect(seen).toEqual([]);
  axis.range = [5, 10];
  fixture.emit({'xaxis.range': axis.range});
  expect(seen).toEqual([true]);
  await zoom.reset();
  expect(axis.range).toEqual([0, 20]);
  expect(seen).toEqual([true, false]);
  zoom.release();
  axis.range = [30, 40];
  fixture.emit({'xaxis.range': axis.range});
  await zoom.reset();
  expect(axis.range).toEqual([30, 40]);
  expect(seen).toEqual([true, false]);
});

test('a native camera mutated in place retains its original reset view', async () => {
  const scene = {
    camera: {
      eye: {x: 1, y: 2, z: 3},
      center: {x: 0, y: 0, z: 0},
      up: {x: 0, y: 0, z: 1},
      projection: {type: 'perspective'}
    }
  };
  const fixture = createPlot({scene});
  const seen: boolean[] = [];
  const zoom = followPlotlyZoom(fixture.plot, fixture.relayout, isZoomed => seen.push(isZoomed));
  scene.camera.eye.x = 8;
  fixture.emit({'scene.camera.eye': scene.camera.eye});
  expect(seen).toEqual([true]);
  await zoom.reset();
  expect(scene.camera.eye).toEqual({x: 1, y: 2, z: 3});
  expect(scene.camera.center).toEqual({x: 0, y: 0, z: 0});
  expect(scene.camera.up).toEqual({x: 0, y: 0, z: 1});
  expect(seen).toEqual([true, false]);
  zoom.release();
});

/*
 * Helpers.
 */

function createPlot(layout: Record<string, unknown>) {
  const listeners = new Set<Listener>();
  const emit = (update: Update): void => {
    for (const listener of listeners) {
      listener(update);
    }
  };
  const plot = {
    _fullLayout: {...layout, dragmode: 'pan'},
    on: (event: string, listener: Listener) => {
      if (event === 'plotly_relayout') {
        listeners.add(listener);
      }
    },
    removeListener: (event: string, listener: Listener) => {
      if (event === 'plotly_relayout') {
        listeners.delete(listener);
      }
    }
  } as unknown as PlottedElement;
  const relayout: PlotlyRelayout = async (_plot, update) => {
    for (const [key, value] of Object.entries(update)) {
      const [name, attribute] = key.split('.') as [string, string];
      const place = layout[name] as Record<string, unknown>;
      place[attribute] = value;
    }
    emit(update);
  };
  return {plot, relayout, emit};
}
