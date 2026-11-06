import {describe, expect, test} from 'vite-plus/test';

import {withTooltipFields} from '#/sandbox/display/vegaTooltip.ts';

/*
 * Tests.
 */

describe('withTooltipFields', () => {
  test('lists a field drawn on two channels once, under the title either gives it', () => {
    const spec = withTooltipFields({
      mark: 'bar',
      encoding: {
        x: {field: 'day', type: 'ordinal', title: null},
        xOffset: {field: 'city'},
        y: {field: 'high', type: 'quantitative', title: 'High (°C)'},
        color: {field: 'city', title: 'City'}
      }
    });
    expect((spec.encoding as Record<string, unknown>).tooltip).toEqual([
      {field: 'day', type: 'ordinal', title: 'Day'},
      {field: 'high', type: 'quantitative', title: 'High (°C)'},
      {field: 'city', title: 'City'}
    ]);
  });

  test('lists positions first, as Vega-Lite does, and reads a day on a UTC scale on UTC', () => {
    const spec = withTooltipFields({
      mark: 'point',
      encoding: {
        color: {field: 'kind'},
        x: {field: 'day', type: 'temporal', scale: {type: 'utc'}, title: 'Day'}
      }
    });
    expect((spec.encoding as Record<string, unknown>).tooltip).toEqual([
      {field: 'day', type: 'temporal', title: 'Day', timeUnit: 'utcyearmonthdate'},
      {field: 'kind', title: 'Kind'}
    ]);
  });

  test('keeps an aggregate or a bin under Vega-Lite’s own title', () => {
    const spec = withTooltipFields({
      mark: 'bar',
      encoding: {x: {field: 'high', bin: {step: 2}}, y: {aggregate: 'count', type: 'quantitative'}}
    });
    expect((spec.encoding as Record<string, unknown>).tooltip).toEqual([
      {field: 'high', bin: {step: 2}},
      {type: 'quantitative', aggregate: 'count'}
    ]);
  });

  test('leaves an author’s own tooltip, and a range drawn from two fields', () => {
    const own = {mark: {type: 'bar', tooltip: false}, encoding: {x: {field: 'a'}}};
    expect(withTooltipFields(own)).toBe(own);
    const listed = {mark: 'bar', encoding: {x: {field: 'a'}, tooltip: [{field: 'a'}]}};
    expect(withTooltipFields(listed)).toBe(listed);
    const binned = {mark: 'bar', encoding: {x: {field: 'start', bin: 'binned'}, x2: {field: 'end'}}};
    expect(withTooltipFields(binned)).toBe(binned);
  });

  test('gives each layer its own list, from the encoding it shares with the others', () => {
    const spec = withTooltipFields({
      encoding: {x: {field: 'day'}},
      layer: [{mark: 'line', encoding: {y: {field: 'high_temp'}}}]
    });
    const [layer] = spec.layer as readonly Record<string, Record<string, unknown>>[];
    expect(layer?.encoding?.tooltip).toEqual([
      {field: 'day', title: 'Day'},
      {field: 'high_temp', title: 'High temp'}
    ]);
  });
});
