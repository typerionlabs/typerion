import {expect, test} from 'vite-plus/test';

import {createPlotlyPointIdentity} from '#/sandbox/display/plotlyPointIdentity.ts';

test('maps original inputs across hidden and empty traces without renumbering', () => {
  const identity = createPlotlyPointIdentity([
    {type: 'pie', labels: ['a', 'b'], visible: 'legendonly'},
    {type: 'scatter', x: []},
    {type: 'treemap', labels: ['root', 'leaf', 'other']},
    {type: 'scatter', x: []}
  ]);
  expect(identity.rowCount).toBe(5);
  expect(identity.traceCount).toBe(4);
  expect([0, 1, 2, 3, 4].map(identity.readTraceCount)).toEqual([2, 0, 3, 0, undefined]);
  expect(identity.toFlat({series: 0, index: 1})).toEqual({series: 0, index: 1});
  expect(identity.toFlat({series: 2, index: 0})).toEqual({series: 0, index: 2});
  expect(identity.toFlat({series: 2, index: 2})).toEqual({series: 0, index: 4});
  expect(identity.toNative({series: 0, index: 2})).toEqual({series: 2, index: 0});
  expect(identity.toNative({series: 0, index: 4})).toEqual({series: 2, index: 2});
  expect(identity.toFlat({series: 1, index: 0})).toBeUndefined();
  expect(identity.toFlat({series: 2, index: 3})).toBeUndefined();
  expect(identity.toNative({series: 1, index: 0})).toBeUndefined();
  expect(identity.toNative({series: 0, index: 5})).toBeUndefined();
  expect(identity.toNative({series: 0, index: -1})).toBeUndefined();
  expect(identity.toFlat({series: 0, index: 0.5})).toBeUndefined();
});

test('counts native and serialized typed arrays and refuses incomplete values', () => {
  const identity = createPlotlyPointIdentity([
    {x: new Float64Array([1, 2])},
    {x: {dtype: 'i2', bdata: 'AQACAAQA'}}
  ]);
  expect(identity.rowCount).toBe(5);
  expect(identity.readTraceCount(1)).toBe(3);
  expect(identity.toFlat({series: 1, index: 2})).toEqual({series: 0, index: 4});
  expect(identity.toNative({series: 0, index: 3})).toEqual({series: 1, index: 1});
  expect(() => createPlotlyPointIdentity([{x: {dtype: 'i2', bdata: 'AQ=='}}])).toThrow();
  expect(() => createPlotlyPointIdentity([{x: {dtype: 'i2', bdata: '!!!'}}])).toThrow();
});
