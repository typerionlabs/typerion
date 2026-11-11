import {expect, test} from 'vite-plus/test';

import {
  checkPartContains,
  clampPick,
  computeBinRange,
  computePointValue,
  computeSnappedBinRange
} from '#/lib/chartPick.ts';
import type {ChartPickAxis} from '#/schemas/chartPicks.ts';

test('respects open range ends and empty category selections', () => {
  expect(checkPartContains({kind: 'range', range: [2, 5], open: 'start'}, 2)).toBe(false);
  expect(checkPartContains({kind: 'range', range: [2, 5], open: 'start'}, 5)).toBe(true);
  expect(checkPartContains({kind: 'range', range: [2, 5], open: 'end'}, 2)).toBe(true);
  expect(checkPartContains({kind: 'range', range: [2, 5], open: 'end'}, 5)).toBe(false);
  expect(checkPartContains({kind: 'categories', categories: []}, 'a')).toBe(false);
  expect(checkPartContains({kind: 'categories', categories: [1]}, '1')).toBe(true);
});

test('compares point dates exactly while keeping booleans distinct from numbers', () => {
  const date = computePointValue({isPicked: true, row: {}, x: new Date(1001)});
  expect(date.contains(new Date(1001))).toBe(true);
  expect(date.contains(1000)).toBe(false);
  const number = computePointValue({isPicked: true, row: {}, x: 1});
  expect(number.contains('1')).toBe(true);
  expect(number.contains(true)).toBe(false);
});

test('clamps categories and preserves open bin boundaries', () => {
  const bins = {edges: [0, 1, 2], closed: 'start'} as const;
  expect(checkPartContains(computeBinRange(bins, 0, 1), 1)).toBe(false);
  expect(computeSnappedBinRange(bins, 0.8, 1.1)).toEqual({kind: 'range', range: [1, 2]});
  const axes: ChartPickAxis[] = [
    {kind: 'category', channel: 'color', title: 'Kind', categories: ['a', 'b'], isOrdered: false}
  ];
  expect(clampPick(axes, [{kind: 'categories', categories: ['b', 'missing', 'b']}])).toEqual([
    {kind: 'categories', categories: ['b']}
  ]);
  expect(clampPick(axes, [{kind: 'categories', categories: []}])).toEqual([
    {kind: 'categories', categories: []}
  ]);
});

test.each([
  {extent: [0, 4], range: [0, 5], open: 'end', at: 4, contains: true},
  {extent: [0, 4], range: [2, 5], open: 'end', at: 4, contains: true},
  {extent: [2, 8], range: [0, 5], open: 'start', at: 2, contains: true},
  {extent: [0, 8], range: [0, 5], open: 'end', at: 5, contains: false}
] as const)(
  'keeps boundary membership when clamping $open onto $extent',
  ({extent, range, open, at, contains}) => {
    const axis: ChartPickAxis = {kind: 'number', channel: 'x', title: 'Value', extent};
    const [part] = clampPick([axis], [{kind: 'range', range, open}]);
    expect(checkPartContains(part!, at)).toBe(contains);
  }
);
