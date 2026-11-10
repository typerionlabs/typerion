import * as v from 'valibot';
import {expect, test} from 'vite-plus/test';

import {chartPickAxisSchema, chartPickPartSchema, chartPickTimeSchema} from '#/schemas/chartPicks.ts';
import {FIGURE_CAPS} from '#/schemas/displays.ts';

test('rejects malformed pick parts', () => {
  expect(v.is(chartPickPartSchema, {kind: 'point', point: {series: 0, index: -1}})).toBe(false);
  expect(v.is(chartPickPartSchema, {kind: 'all', extra: true})).toBe(false);
});

test('rejects oversized category lists before reading entries and stops at the text budget', () => {
  const budget = FIGURE_CAPS['vega-lite'].length;
  const oversized: unknown[] = [];
  oversized.length = budget + 1;
  Object.defineProperty(oversized, 0, {
    get: () => {
      throw new Error('Read an oversized list');
    }
  });
  expect(v.is(chartPickPartSchema, {kind: 'categories', categories: oversized})).toBe(false);

  const categories = ['x'.repeat(budget), 'y', 'unread'];
  Object.defineProperty(categories, 2, {
    get: () => {
      throw new Error('Read past the text budget');
    }
  });
  expect(v.is(chartPickPartSchema, {kind: 'categories', categories})).toBe(false);
  expect(
    v.is(chartPickAxisSchema, {
      kind: 'category',
      channel: 'color',
      title: '',
      categories: [],
      isOrdered: false,
      colors: ['x'.repeat(budget + 1)]
    })
  ).toBe(false);
});

test('time picks stay within the shared calendar and Python year boundaries', () => {
  const first = Date.parse('0001-01-01T00:00:00Z');
  const last = Date.parse('9999-12-31T23:59:59.999Z');
  expect(v.is(chartPickTimeSchema, first)).toBe(true);
  expect(v.is(chartPickTimeSchema, first - 1)).toBe(false);
  expect(v.is(chartPickTimeSchema, last)).toBe(true);
  expect(v.is(chartPickTimeSchema, last + 1)).toBe(false);
  const axis = {kind: 'time', channel: 'x', title: '', extent: [first, last], isDays: false};
  expect(v.is(chartPickAxisSchema, axis)).toBe(true);
  expect(v.is(chartPickAxisSchema, {...axis, extent: [first - 1, last]})).toBe(false);
  expect(v.is(chartPickAxisSchema, {...axis, extent: [first, last + 1]})).toBe(false);
});
