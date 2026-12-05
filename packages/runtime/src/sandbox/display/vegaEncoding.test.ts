import {expect, test} from 'vite-plus/test';

import {readVegaEncoding, toVegaCategory, toVegaNumber} from '#/sandbox/display/vegaEncoding.ts';

/*
 * Tests.
 */

test('keeps numeric-looking categories distinct while normalizing continuous coordinates', () => {
  const day = new Date('2025-02-03T04:05:06.789Z');
  expect(toVegaCategory('001')).toBe('001');
  expect(toVegaCategory(1)).toBe(1);
  expect(toVegaNumber('001')).toBe(1);
  expect(toVegaCategory(day)).toBe(1_738_555_506_789);
  expect(toVegaNumber(day)).toBe(1_738_555_506_789);
});

test('reads a nested composed channel without replacing an authored outer channel', () => {
  const spec = {
    encoding: {color: {field: 'region'}},
    spec: {hconcat: [{mark: 'point'}, {encoding: {x: {field: 'distance'}}}]}
  };
  expect(readVegaEncoding(spec, 'x')?.definition).toEqual({field: 'distance'});
  expect(readVegaEncoding(spec, 'color')?.definition).toEqual({field: 'region'});
  expect(readVegaEncoding(spec, 'y')).toBeUndefined();
});
