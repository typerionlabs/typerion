import {describe, expect, test} from 'vite-plus/test';

import {
  checkHasScaleBoundInterval,
  computeChartName,
  parseSpec,
  useUtcForDays
} from '#/sandbox/display/vegaDisplay.ts';

/*
 * Constants.
 */

const SCALE_BOUND_UNIT = {
  mark: 'point',
  params: [{name: 'reader', select: {type: 'interval'}, bind: 'scales'}]
};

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

describe('checkHasScaleBoundInterval', () => {
  test('recognizes object and shorthand interval bindings without opting in other parameters', () => {
    expect(checkHasScaleBoundInterval(SCALE_BOUND_UNIT)).toBe(true);
    expect(
      checkHasScaleBoundInterval({
        mark: 'point',
        params: [{name: 'reader', select: 'interval', bind: 'scales'}]
      })
    ).toBe(true);
    for (const params of [
      [{name: 'brush', select: {type: 'interval'}}],
      [{name: 'pick', select: {type: 'point'}, bind: 'scales'}],
      [{name: 'amount', value: 10, bind: {input: 'range'}}]
    ]) {
      expect(checkHasScaleBoundInterval({mark: 'point', params})).toBe(false);
    }
  });

  test('finds intervals in composed, faceted and repeated views', () => {
    for (const key of ['layer', 'hconcat', 'vconcat', 'concat']) {
      expect(checkHasScaleBoundInterval({[key]: [{mark: 'point'}, SCALE_BOUND_UNIT]}), key).toBe(true);
    }
    expect(
      checkHasScaleBoundInterval({
        facet: {field: 'category'},
        spec: {layer: [SCALE_BOUND_UNIT, {mark: 'line'}]}
      })
    ).toBe(true);
    expect(checkHasScaleBoundInterval({repeat: ['time'], spec: SCALE_BOUND_UNIT})).toBe(true);
  });

  test('recognizes legacy intervals and keeps the compiler precedence over modern parameters', () => {
    const legacy = {
      mark: 'point',
      selection: {reader: {type: 'interval', bind: 'scales'}}
    };
    expect(checkHasScaleBoundInterval(legacy)).toBe(true);
    expect(checkHasScaleBoundInterval({layer: [legacy]})).toBe(true);
    expect(
      checkHasScaleBoundInterval({
        ...SCALE_BOUND_UNIT,
        selection: {picked: {type: 'single', fields: ['time'], bind: {input: 'range'}}}
      })
    ).toBe(false);
  });

  test('keeps ordinary charts and example metadata outside the wheel policy', () => {
    expect(checkHasScaleBoundInterval({mark: 'point'})).toBe(false);
    expect(checkHasScaleBoundInterval({mark: 'point', usermeta: {example: SCALE_BOUND_UNIT}})).toBe(false);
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
