import {describe, expect, test} from 'vite-plus/test';

import {computeChartDisplay, describeOversizedFigure} from '#/sandbox/figures.ts';
import type {FigureValue} from '#/schemas/displays.ts';
import {FIGURE_CAPS} from '#/schemas/limits.ts';

/*
 * Constants.
 */

const SCHEMA = 'https://vega.github.io/schema/vega-lite/v6.json';

/*
 * Tests.
 */

describe('computeChartDisplay', () => {
  test('retains missing data keys in the recorded chart spec', () => {
    const spec = {mark: 'point', data: {values: [{label: 'missing', amount: null}]}};
    const captured = JSON.parse(computeChartDisplay(spec).specJson);
    expect(captured.data.values).toEqual([{label: 'missing', amount: null}]);
  });

  test.each(['mark', 'layer', 'concat', 'hconcat', 'vconcat', 'facet', 'repeat', 'spec'])(
    'defaults a schema-free %s spec without mutating its input',
    drawing => {
      const spec = Object.freeze({[drawing]: drawing === 'mark' ? 'bar' : [], data: {values: []}});
      expect(JSON.parse(computeChartDisplay(spec).specJson)).toEqual({$schema: SCHEMA, ...spec});
      expect(spec).not.toHaveProperty('$schema');
    }
  );

  test('accepts encoding without top-level data and preserves explicit older schemas', () => {
    expect(JSON.parse(computeChartDisplay({mark: 'bar', encoding: {}}).specJson)).toEqual({
      $schema: SCHEMA,
      mark: 'bar',
      encoding: {}
    });
    const older = {$schema: 'https://vega.github.io/schema/vega-lite/v5.json', mark: 'bar'};
    expect(computeChartDisplay(older).specJson).toBe(JSON.stringify(older));
  });

  test.each([
    {},
    {mark: 'bar'},
    {data: {}},
    [],
    null,
    1,
    {$schema: 'https://vega.github.io/schema/vega/v5.json', mark: 'bar', data: {}},
    {$schema: null, mark: 'bar', data: {}},
    document.createElement('div'),
    document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  ])('keeps the existing refusal for non-specs and other schemas: %j', spec => {
    expect(() => computeChartDisplay(spec)).toThrow('chart takes a Vega-Lite spec, with its $schema.');
  });

  test('refuses a spec JSON cannot carry, rather than leave the cell blank', () => {
    expect(() => computeChartDisplay({$schema: SCHEMA, data: {values: [{n: 1n}]}})).toThrow(
      'holds something JSON cannot carry'
    );
  });
});

describe('describeOversizedFigure', () => {
  test.each(['svg', 'vega-lite', 'plotly'] as const)('enforces the %s drawing boundary', kind => {
    const limit = FIGURE_CAPS[kind].length;
    expect(describeOversizedFigure(createFigure(kind, limit))).toBeUndefined();
    expect(describeOversizedFigure(createFigure(kind, limit + 1))).not.toBeUndefined();
  });
});

/*
 * Helpers.
 */

function createFigure(kind: FigureValue['kind'], length: number): FigureValue {
  const drawing = 'x'.repeat(length);
  if (kind === 'svg') {
    return {kind, markup: drawing};
  }
  if (kind === 'plotly') {
    return {kind, figureJson: drawing, plotlyVersion: '4.1.1'};
  }
  return {kind, specJson: drawing};
}
