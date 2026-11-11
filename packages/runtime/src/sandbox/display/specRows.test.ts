import {describe, expect, test} from 'vite-plus/test';

import {checkHoldsRows, computeRowField, markSpecRows, readSpecRows} from '#/sandbox/display/specRows.ts';

describe('Vega source rows', () => {
  test('keeps authored marker fields intact when assigning row identities', () => {
    const spec = {data: {values: [{__row: 'authored', value: 12}]}, encoding: {x: {field: '__row'}}};
    const marker = computeRowField(spec);
    expect(marker).not.toBe('__row');
    expect(readSpecRows(markSpecRows(spec))).toEqual([{__row: 'authored', value: 12, [marker]: 0}]);
    expect(spec.data.values[0]?.__row).toBe('authored');
  });

  test('preserves named datasets and identifies empty inline data', () => {
    const spec = {data: {name: 'table'}, datasets: {table: [{value: 1}], other: [{value: 2}]}};
    const marked = markSpecRows(spec);
    expect(readSpecRows(marked)?.[0]).toEqual({value: 1, [computeRowField(spec)]: 0});
    expect(marked.datasets).toEqual(expect.objectContaining({other: [{value: 2}]}));
    expect(checkHoldsRows({data: {values: []}})).toBe(true);
  });

  test('returns the original empty source array with its column metadata', () => {
    const rows = Object.assign([] as Record<string, unknown>[], {columnTypes: {id: 'number'}});
    const spec = {data: {values: rows}};
    expect(readSpecRows(spec)).toBe(rows);
    expect(readSpecRows(spec)).toHaveProperty('columnTypes', {id: 'number'});
    expect(markSpecRows(spec)).toBe(spec);
  });
});
