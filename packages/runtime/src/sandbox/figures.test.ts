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
