import {afterEach, expect, test, vi} from 'vite-plus/test';

import {admitPickMessage, checkPickMetadataBudget, computeTablePoints} from '#/lib/chartPickAdmission.ts';
import {MEBIBYTE} from '#/schemas/limits.ts';

/*
 * Constants.
 */

const LIMIT = 4 * MEBIBYTE;

const SVG_BOX = {left: 0, top: 0, width: 300, height: 180} as const;

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
});

test('shares the metadata budget across descriptors and nested event fields', () => {
  const category = 'a'.repeat(MEBIBYTE + 100);
  const control = descriptor([category]);
  expect(checkPickMetadataBudget([control, control, control], 'controls')).toBe(true);
  expect(checkPickMetadataBudget([control, control, control, control], 'controls')).toBe(false);
  expect(
    checkPickMetadataBudget(
      {
        event: {
          controls: [control, control, control],
          display: {
            pick: {controlId: 0, bindingId: 'binding', channels: ['x'], axes: [axis([category])]}
          }
        }
      },
      'message'
    )
  ).toBe(false);
});

test('charges recorded legend bindings and input against the existing shared chart budget', () => {
  const category = 'a'.repeat(MEBIBYTE + 100);
  const legendPick = {controlId: 0, channels: ['color'], axes: [axis([category])]};
  expect(checkPickMetadataBudget({display: {legendPick}}, 'message')).toBe(true);
  expect(
    checkPickMetadataBudget(
      {
        controls: [descriptor([category]), descriptor([category]), descriptor([category])],
        display: {legendPick}
      },
      'message'
    )
  ).toBe(false);
  expect(
    checkPickMetadataBudget(
      {
        type: 'recorded-legend-pick',
        controlId: 0,
        revision: 1,
        pick: [{kind: 'categories', categories: [category, category, category, category]}]
      },
      'message'
    )
  ).toBe(false);
});

test('rejects impossible numeric category and point counts before reading an element', () => {
  const categories: unknown[] = [];
  categories.length = 3 * MEBIBYTE;
  const points: unknown[] = [];
  points.length = 200_000;
  const read = vi.fn(() => 0);
  Object.defineProperty(categories, '0', {get: read});
  Object.defineProperty(points, '0', {get: read});
  expect(checkPickMetadataBudget([axis(categories)], 'axes')).toBe(false);
  expect(checkPickMetadataBudget([{kind: 'points', points}], 'parts')).toBe(false);
  expect(read).not.toHaveBeenCalled();
});

test('admits near-budget metadata and counts string escaping', () => {
  const category = 'a'.repeat(LIMIT - 200);
  expect(checkPickMetadataBudget([axis([category])], 'axes')).toBe(true);
  expect(checkPickMetadataBudget([axis(['\n'.repeat(LIMIT / 2)])], 'axes')).toBe(false);
  expect(checkPickMetadataBudget([axis([1e-200, 1e200])], 'axes')).toBe(true);
});

test('charges malformed traversals across callers and resets the window', () => {
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
  const malformed = {event: {controls: [descriptor(['a'.repeat(LIMIT - 1000), {}])]}};
  const valid = {event: {controls: [descriptor(['a'.repeat(LIMIT - 200)])]}};
  for (let i = 0; i < 4; i += 1) {
    expect(admitPickMessage(malformed)).toBe(false);
  }
  expect(admitPickMessage(valid)).toBe(false);
  expect(admitPickMessage({type: 'exports-changed', exports: [{value: valid}]})).toBe(true);
  vi.setSystemTime(11_000);
  expect(admitPickMessage(valid)).toBe(true);
});

test('bounds chart projection requests and responses before reading oversized point lists', () => {
  const points: unknown[] = [];
  points.length = 200_000;
  const read = vi.fn(() => ({series: 0, index: 0}));
  Object.defineProperty(points, '0', {get: read});
  expect(
    checkPickMetadataBudget(
      {
        type: 'query-table',
        query: {pointProjection: {tableId: 1, controlId: 0, bindingId: 'chart', only: points}}
      },
      'message'
    )
  ).toBe(false);
  expect(checkPickMetadataBudget({type: 'table-page', page: {rowPoints: points}}, 'message')).toBe(false);
  expect(checkPickMetadataBudget({event: {display: {data: {pagePoints: points}}}}, 'message')).toBe(false);
  expect(read).not.toHaveBeenCalled();
});

test('refuses an oversized matching projection before reading source indices instead of returning a prefix', () => {
  const rows: number[] = [];
  rows.length = 200_000;
  const read = vi.fn(() => 0);
  Object.defineProperty(rows, '0', {get: read});
  expect(computeTablePoints(rows, [])).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
});

test('walks numeric and band SVG axes while treating a drawn legend extent as a scalar', () => {
  const map = {
    box: SVG_BOX,
    x: {
      kind: 'continuous',
      domain: [0, 100],
      range: [0, 300],
      scale: 'linear',
      bins: {edges: [0, 50, 100], closed: 'start'}
    },
    y: {kind: 'bands', bands: [{category: 'A', start: 0, end: 180}]},
    panels: [SVG_BOX],
    legend: {categories: ['A'], colors: [], extent: 'across'}
  };
  expect(checkPickMetadataBudget(map, 'svgMap')).toBe(true);
});

test('shares one message budget across SVG legend and control-axis metadata', () => {
  const category = 'a'.repeat(MEBIBYTE + 100);
  const map = {
    box: SVG_BOX,
    legend: {categories: [category, category, category], colors: [], extent: 'box'}
  };
  expect(checkPickMetadataBudget(map, 'svgMap')).toBe(true);
  expect(
    checkPickMetadataBudget({event: {display: {pick: {axes: [axis([category])]}, pickMap: map}}}, 'message')
  ).toBe(false);
});

test('refuses SVG legend accessors and impossible panel lists before reading them', () => {
  const read = vi.fn(() => []);
  const legend = {colors: [], extent: 'box'};
  Object.defineProperty(legend, 'categories', {get: read});
  expect(checkPickMetadataBudget({box: SVG_BOX, legend}, 'svgMap')).toBe(false);
  const panels: unknown[] = [];
  panels.length = LIMIT;
  Object.defineProperty(panels, '0', {get: read});
  expect(checkPickMetadataBudget({box: SVG_BOX, panels}, 'svgMap')).toBe(false);
  expect(read).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

function axis(categories: readonly unknown[]) {
  return {kind: 'category', channel: 'x', title: 'Category', categories, isOrdered: false};
}

function descriptor(categories: readonly unknown[]) {
  return {
    kind: 'chartPick',
    id: 0,
    label: undefined,
    bindingId: 'binding',
    axes: [axis(categories)],
    value: []
  };
}
