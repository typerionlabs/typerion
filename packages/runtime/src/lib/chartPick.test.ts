import {expect, test} from 'vite-plus/test';

import {checkPartContains, computePointValue} from '#/lib/chartPick.ts';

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
