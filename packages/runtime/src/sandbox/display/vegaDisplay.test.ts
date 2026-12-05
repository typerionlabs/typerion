import {markCalendarDate} from '@typerionlabs/format/temporal';
import {describe, expect, test} from 'vite-plus/test';

import {
  checkHasScaleBoundInterval,
  parseSpec,
  showVegaLite,
  useUtcForDays
} from '#/sandbox/display/vegaDisplay.ts';
import {computeChartDisplay} from '#/sandbox/figures.ts';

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
  test('keeps nullable calendar fields on UTC axes, including explicit tooltips', () => {
    const field = {field: 'day', type: 'temporal'};
    const spec = useUtcForDays({
      data: {values: [{day: '2026-11-03'}, {day: null}]},
      mark: 'point',
      encoding: {x: field, tooltip: [field]}
    });
    expect(spec.encoding).toEqual({
      x: {...field, scale: {type: 'utc'}},
      tooltip: [{...field, timeUnit: 'utcyearmonthdate'}]
    });
  });

  test('keeps facet and layer-local calendar data in UTC without borrowing another view’s rows', () => {
    const x = {field: 'day', type: 'temporal'};
    const facet = useUtcForDays({
      data: {values: [{day: '2026-11-03'}]},
      facet: {field: 'group'},
      spec: {mark: 'point', encoding: {x}}
    });
    expect(facet.spec).toEqual({mark: 'point', encoding: {x: {...x, scale: {type: 'utc'}}}});
    const layers = useUtcForDays({
      data: {values: [{day: '2026-11-01'}]},
      datasets: {calendar: [{day: '2026-11-05'}]},
      layer: [
        {data: {values: [{day: '2026-11-03'}]}, mark: 'point', encoding: {x}},
        {data: {values: [{day: '2026-11-03T00:00:00Z'}]}, mark: 'line', encoding: {x}},
        {data: {name: 'calendar'}, mark: 'point', encoding: {x}}
      ]
    });
    expect(layers.layer).toEqual([
      {data: {values: [{day: '2026-11-03'}]}, mark: 'point', encoding: {x: {...x, scale: {type: 'utc'}}}},
      {data: {values: [{day: '2026-11-03T00:00:00Z'}]}, mark: 'line', encoding: {x}},
      {data: {name: 'calendar'}, mark: 'point', encoding: {x: {...x, scale: {type: 'utc'}}}}
    ]);
  });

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

test('draws the calendar day rather than the local day of its UTC midnight', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  const display = computeChartDisplay({
    width: 320,
    data: {values: [{day: markCalendarDate(new Date('2026-11-03'))}, {day: null}]},
    mark: 'text',
    encoding: {text: {field: 'day', type: 'temporal', format: '%Y-%m-%d'}}
  });
  let dispose: (() => void) | undefined;
  try {
    dispose = await showVegaLite(root, display, 'light', () => true, {
      picking: undefined,
      zoom: {onReady: () => undefined, onZoom: () => undefined},
      onDrawing: () => undefined
    });
    expect(root.querySelector('svg')?.textContent).toContain('2026-11-03');
  } finally {
    dispose?.();
    root.remove();
  }
});
