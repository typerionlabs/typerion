import {describe, expect, test} from 'vite-plus/test';

import {computeChartDisplay, describeOversizedFigure} from '#/sandbox/figures.ts';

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
  test("names the size of a figure past its kind's cap, and the cap", () => {
    expect(describeOversizedFigure({kind: 'vega-lite', specJson: 'x'.repeat(4_500_000)})).toBe(
      'This figure is 4.3 MB, past the 4 MB a Vega-Lite figure can be. Plot fewer points, keep only the columns you chart, or summarize them.'
    );
  });
});
