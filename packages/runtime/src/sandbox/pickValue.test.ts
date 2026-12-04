import {isCalendarDate} from '@typerionlabs/format/temporal';
import {expect, test} from 'vite-plus/test';

import {parsePickData, readPickData, revivePickData} from '#/sandbox/pickValue.ts';

test('retains calendar identity on a day-axis range', () => {
  const at = Date.parse('2026-11-03');
  const pick = revivePickData({
    kind: 'axis',
    axis: {kind: 'time', channel: 'x', title: 'Day', extent: [at, at], isDays: true},
    part: {kind: 'all'}
  });
  if (!('range' in pick)) {
    throw new Error('Expected a day-axis range.');
  }
  expect(isCalendarDate(pick.range?.[0])).toBe(true);
});

test('preserves time ranges and open ends through private transport', () => {
  const pick = revivePickData({
    kind: 'axis',
    axis: {kind: 'time', channel: 'x', title: 'Time', extent: [0, 100], isDays: false},
    part: {kind: 'range', range: [10, 20], open: 'end'}
  });
  const data = readPickData(pick);
  expect(data).toBeDefined();
  const restored = revivePickData(data!);
  if (!('contains' in restored) || !('range' in restored)) {
    throw new Error('Expected an axis pick');
  }
  expect(restored.range?.[0]).toEqual(new Date(10));
  expect(restored.contains(new Date(20))).toBe(false);
  expect(readPickData({isPicked: true, range: [10, 20]})).toBeUndefined();
  expect(
    parsePickData(
      Object.defineProperty({}, 'kind', {
        get() {
          throw new Error('accessed');
        }
      })
    )
  ).toBeUndefined();
});

test('rejects nested axis arrays without expanding shared graphs', () => {
  const reads = {descriptors: 0};
  const shared = new Proxy([1, 2], {
    getOwnPropertyDescriptor(target, key) {
      reads.descriptors += 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  const nested = [shared, shared];
  const data = {
    kind: 'axis',
    axis: {kind: 'number', channel: 'x', title: '', extent: [nested, nested]},
    part: {kind: 'all'}
  };
  expect(parsePickData(data)).toBeUndefined();
  expect(reads.descriptors).toBe(0);
});

test('charges a shared budget across picks and repeated axis payloads', () => {
  const axis = {
    kind: 'axis',
    axis: {kind: 'category', channel: 'x', title: '', categories: ['a', 'b'], isOrdered: false},
    part: {kind: 'categories', categories: ['a']}
  };
  const single = {remaining: 100};
  expect(parsePickData(axis, single)).toBeDefined();
  const cost = 100 - single.remaining;
  const shared = {remaining: cost};
  expect(parsePickData(axis, shared)).toBeDefined();
  expect(parsePickData(axis, shared)).toBeUndefined();
  expect(parsePickData({kind: 'xy', x: axis, y: axis}, {remaining: cost + 3})).toBeUndefined();
  expect(parsePickData({kind: 'xy', x: axis, y: axis}, {remaining: cost * 2 + 3})).toBeDefined();
});

test('rejects out-of-calendar dates throughout native point payloads', () => {
  for (const iso of ['0000-01-01T00:00:00Z', '+010000-01-01T00:00:00Z']) {
    const date = new Date(iso);
    for (const data of [
      {kind: 'point', isPicked: true, row: {x: date}, x: date},
      {kind: 'point', isPicked: true, row: {nested: new Map([['date', date]])}, x: 1},
      {kind: 'points', rows: [{nested: new Set([date])}]}
    ]) {
      expect(() => parsePickData(data)).toThrow(/1.*9999/);
    }
  }
  for (const iso of ['0001-01-01T00:00:00Z', '9999-12-31T23:59:59.999Z']) {
    const date = new Date(iso);
    const data = {kind: 'point', isPicked: true, row: {x: date}, x: date};
    expect(parsePickData(data)).toMatchObject({row: {x: date}, x: date});
  }
});

test('rejects selected time endpoints outside the shared calendar on either XY axis', () => {
  const axis = {kind: 'time', channel: 'x', title: 'Time', extent: [0, 100], isDays: false};
  const ordinary = {kind: 'axis', axis, part: {kind: 'all'}};
  for (const range of [
    [Date.parse('0001-01-01T00:00:00Z') - 1, 0],
    [0, Date.parse('9999-12-31T23:59:59.999Z') + 1]
  ]) {
    const invalid = {kind: 'axis', axis, part: {kind: 'range', range}};
    for (const data of [
      invalid,
      {kind: 'xy', x: invalid, y: ordinary},
      {kind: 'xy', x: ordinary, y: invalid}
    ]) {
      expect(() => parsePickData(data)).toThrow(/1.*9999/);
    }
  }
});

test('rejects fractional time endpoints before consumers can round them differently', () => {
  const axis = {kind: 'time', channel: 'x', title: 'Time', extent: [-10, 10], isDays: false} as const;
  for (const range of [
    [0.5, 2.5],
    [-2.5, -0.5]
  ] as const) {
    expect(() => parsePickData({kind: 'axis', axis, part: {kind: 'range', range}})).toThrow(
      /whole milliseconds/
    );
  }
});
