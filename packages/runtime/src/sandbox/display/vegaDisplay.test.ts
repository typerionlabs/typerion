import {describe, expect, test} from 'vite-plus/test';

import {computeChartName, parseSpec, useUtcForDays} from '#/sandbox/display/vegaDisplay.ts';

/*
 * Tests.
 */

describe('parseSpec', () => {
  test("drops the spec's own embed options, which would override the frame's, and keeps its other metadata", () => {
    const spec = parseSpec(
      JSON.stringify({mark: 'point', usermeta: {embedOptions: {renderer: 'canvas'}, source: 'notebook'}})
    );

    expect(spec).toEqual({mark: 'point', usermeta: {source: 'notebook'}});
  });
});

describe('useUtcForDays', () => {
  test('puts a time axis of plain days on UTC, in a layer too, and leaves an author’s scale', () => {
    const day = {field: 'day', type: 'temporal'};
    const spec = useUtcForDays({
      data: {values: [{day: '2026-11-06'}, {day: '2026-11-07'}]},
      layer: [
        {mark: 'line', encoding: {x: day}},
        {mark: 'point', encoding: {x: {...day, scale: {type: 'time'}}}}
      ]
    });

    expect(spec.layer).toEqual([
      {mark: 'line', encoding: {x: {...day, scale: {type: 'utc'}}}},
      {mark: 'point', encoding: {x: {...day, scale: {type: 'time'}}}}
    ]);
  });
});

describe('computeChartName', () => {
  test('names a chart by its description, then its title, then its axes', () => {
    expect(computeChartName({description: 'Rain', title: 'Weather'})).toBe('Rain');
    expect(computeChartName({title: {text: ['Rain', 'by day']}})).toBe('Rain by day');
    expect(
      computeChartName({layer: [{encoding: {x: {field: 'day'}, y: {field: 'average_high', title: 'High'}}}]})
    ).toBe('Chart of High by Day');
  });
});
