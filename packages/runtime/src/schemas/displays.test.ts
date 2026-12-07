import * as v from 'valibot';
import {describe, expect, test} from 'vite-plus/test';

import {
  chartRedrawSchema,
  computeRecordedDisplay,
  deferredRecordedFigureSchema,
  displayValueSchema,
  recordedDisplayValueSchema,
  recordedFigureValueSchema,
  reviveRecordedDisplay
} from '#/schemas/displays.ts';
import type {ChartMark, DisplayValue} from '#/schemas/displays.ts';
import {
  FIGURE_CAPS,
  MAX_CHART_MARKS,
  MAX_MARK_LINES,
  MAX_MARKS_TEXT_LENGTH,
  MAX_TEXT_LENGTH
} from '#/schemas/limits.ts';

/*
 * Constants.
 */

const MARKUP = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="3"/></svg>';

const MARKS: readonly ChartMark[] = [
  {x: 10, y: 20, lines: ['High: 2', 'Rain: 1']},
  {x: 30, y: 5, lines: ['Kind: wet'], box: [25, 5, 35, 80]}
];

const PLOT_PICK = {
  controlId: 0,
  bindingId: 'plot',
  channels: ['x'],
  axes: [{kind: 'number', channel: 'x', title: 'High', extent: [0, 9]}]
} as const;

const PICK_MAP = {
  box: {left: 40, top: 20, width: 600, height: 360},
  x: {kind: 'continuous', domain: [0, 9], range: [40, 640], scale: 'linear'}
} as const;

/*
 * Tests.
 */

test.each([
  {
    kind: 'svg',
    markup: MARKUP,
    pickMap: {...PICK_MAP, legend: {categories: ['A', 'B'], colors: [], extent: 'box'}}
  },
  {kind: 'vega-lite', specJson: '{"mark":"point"}'},
  {kind: 'plotly', figureJson: '{"data":[]}', plotlyVersion: '4.1.1'}
])('a recorded $kind legend retains its semantic control without a live capability', drawing => {
  const pick = {
    controlId: 2,
    bindingId: 'live-only',
    channels: ['color'],
    axes: [{kind: 'category', channel: 'color', title: 'Kinds', categories: ['A', 'B'], isOrdered: false}]
  };
  const display = v.parse(displayValueSchema, {...drawing, pick});
  const recorded = computeRecordedDisplay(display);
  if (recorded.kind === 'table') {
    throw new Error('A chart became a table.');
  }
  const semantic = {controlId: pick.controlId, channels: pick.channels, axes: pick.axes};
  expect(recorded.legendPick).toEqual(semantic);
  expect(JSON.stringify(recorded)).not.toContain(pick.bindingId);
  const restored = reviveRecordedDisplay(v.parse(recordedFigureValueSchema, recorded));
  expect(restored.pick).toBeUndefined();
  expect(restored.legendPick).toEqual(semantic);
  if (restored.kind === 'svg') {
    expect(restored.pickMap?.legend?.categories).toEqual(['A', 'B']);
  }
});
describe('SVG chart marks', () => {
  test('carry a Plot figure with its marks, pick and pick map, and record only its marks', () => {
    const display = v.parse(displayValueSchema, {
      kind: 'svg',
      markup: MARKUP,
      marks: MARKS,
      pick: PLOT_PICK,
      pickMap: PICK_MAP
    });
    const recorded = computeRecordedDisplay(display);

    expect(recorded).toEqual({kind: 'svg', markup: MARKUP, marks: MARKS});
    expect(v.is(recordedFigureValueSchema, recorded)).toBe(true);
    expect(v.is(recordedFigureValueSchema, {...recorded, pick: PLOT_PICK})).toBe(false);
    expect(v.is(recordedFigureValueSchema, {...recorded, pickMap: PICK_MAP})).toBe(false);
  });

  test('records why a chart carries no marks, and refuses one that carries both', () => {
    const display = v.parse(displayValueSchema, {kind: 'svg', markup: MARKUP, marksError: 'Too much.'});

    expect(computeRecordedDisplay(display)).toEqual({kind: 'svg', markup: MARKUP, marksError: 'Too much.'});
    const both = {kind: 'svg', markup: MARKUP, marks: MARKS, marksError: 'Too much.'};
    expect(v.is(displayValueSchema, both)).toBe(false);
    expect(v.is(recordedFigureValueSchema, both)).toBe(false);
  });

  test('requires fresh marks or an error on redraws, but not generic SVG figures', () => {
    const figure = {kind: 'svg', markup: MARKUP};
    const redraw = {
      ...figure,
      chartId: 1,
      zoom: {
        box: {left: 0, top: 0, width: 10, height: 10},
        x: {kind: 'continuous', domain: [0, 1], range: [0, 10], scale: 'linear'},
        isZoomed: false
      }
    };

    expect(v.is(displayValueSchema, figure)).toBe(true);
    expect(v.is(recordedFigureValueSchema, figure)).toBe(true);
    expect(v.is(chartRedrawSchema, {...redraw, marks: MARKS})).toBe(true);
    expect(v.is(chartRedrawSchema, {...redraw, marks: []})).toBe(true);
    expect(v.is(chartRedrawSchema, {...redraw, marksError: 'Marks unavailable.'})).toBe(true);
    expect(v.is(chartRedrawSchema, redraw)).toBe(false);
    expect(v.is(chartRedrawSchema, {...redraw, marks: MARKS, marksError: 'Marks unavailable.'})).toBe(false);
  });

  test('admits drawn legends and shared panels while refusing ambiguous keys and empty panel bounds', () => {
    const map = {
      ...PICK_MAP,
      x: {...PICK_MAP.x, bins: {edges: [0, 3, 6, 9], closed: 'start'}},
      panels: [{left: 700, top: 20, width: 300, height: 180}],
      legend: {categories: ['Dry', 'Wet'], colors: ['#336699', '#996633'], extent: 'across'}
    };
    const figure = {kind: 'svg', markup: MARKUP, pick: PLOT_PICK, pickMap: map};
    expect(v.is(displayValueSchema, figure)).toBe(true);
    expect(
      v.is(displayValueSchema, {
        ...figure,
        pickMap: {...map, legend: {...map.legend, colors: []}}
      })
    ).toBe(true);
    expect(
      v.is(displayValueSchema, {
        ...figure,
        pickMap: {...map, legend: {...map.legend, colors: ['#336699']}}
      })
    ).toBe(false);
    expect(
      v.is(displayValueSchema, {
        ...figure,
        pickMap: {...map, panels: [{...map.panels[0], width: 0}]}
      })
    ).toBe(false);
  });

  test.each<[string, readonly unknown[]]>([
    ['more marks than the cap', Array.from({length: MAX_CHART_MARKS + 1}, () => ({x: 0, y: 0, lines: []}))],
    [
      'a mark with more lines than the cap',
      [{x: 0, y: 0, lines: Array.from({length: MAX_MARK_LINES + 1}, () => 'a')}]
    ],
    ['a line past the text cap', [{x: 0, y: 0, lines: ['a'.repeat(MAX_TEXT_LENGTH + 1)]}]],
    [
      'more text in all than the cap',
      Array.from({length: Math.ceil(MAX_MARKS_TEXT_LENGTH / MAX_TEXT_LENGTH) + 1}, () => ({
        x: 0,
        y: 0,
        lines: ['a'.repeat(MAX_TEXT_LENGTH)]
      }))
    ],
    ['a mark placed at no number', [{x: Number.NaN, y: 0, lines: []}]]
  ])('refuses %s, live or recorded', (_name, marks) => {
    expect(v.is(displayValueSchema, {kind: 'svg', markup: MARKUP, marks})).toBe(false);
    expect(v.is(recordedFigureValueSchema, {kind: 'svg', markup: MARKUP, marks})).toBe(false);
  });
});

describe('recorded display data', () => {
  test('keeps the real SVG and its first data page while refusing native zoom and table authority', () => {
    const display: DisplayValue = {
      kind: 'svg',
      markup: '<svg xmlns="http://www.w3.org/2000/svg"><circle r="3"/></svg>',
      chartId: 17,
      zoom: {
        box: {left: 0, top: 0, width: 100, height: 80},
        x: {kind: 'continuous', domain: [0, 10], range: [0, 100], scale: 'linear'},
        isZoomed: false
      },
      data: {columns: [{name: 'x', align: 'end'}], rows: [['3']], rowCount: 12_000, tableId: 4}
    };
    const recorded = computeRecordedDisplay(display);

    expect(recorded).toEqual({
      kind: 'svg',
      markup: display.markup,
      data: {columns: [{name: 'x', align: 'end'}], rows: [['3']], rowCount: 12_000}
    });
    expect(v.is(recordedFigureValueSchema, display)).toBe(false);
    expect(v.is(recordedFigureValueSchema, recorded)).toBe(true);
  });

  test('records the Vega spec and first-page data without granting a live binding or table handle', () => {
    const display: DisplayValue = {
      kind: 'vega-lite',
      specJson: '{"mark":"point"}',
      pick: {
        controlId: 2,
        bindingId: 'live-chart',
        channels: ['x'],
        axes: [{kind: 'number', channel: 'x', title: 'Value', extent: [0, 10]}]
      },
      data: {
        columns: [{name: 'value', align: 'end'}],
        rows: [['8']],
        rowCount: 40,
        tableId: 9,
        pagePoints: [{series: 0, index: 0}]
      }
    };
    const recorded = computeRecordedDisplay(display);

    expect(recorded).toEqual({
      kind: 'vega-lite',
      specJson: display.specJson,
      data: {columns: [{name: 'value', align: 'end'}], rows: [['8']], rowCount: 40}
    });
    expect(v.is(recordedFigureValueSchema, display)).toBe(false);
    expect(v.is(recordedFigureValueSchema, recorded)).toBe(true);
    if (recorded.kind !== 'vega-lite' || recorded.data === undefined) {
      throw new Error('The record lost its chart data.');
    }
    expect(v.is(recordedFigureValueSchema, {...recorded, data: {...recorded.data, tableId: 9}})).toBe(false);
    expect(
      v.is(recordedFigureValueSchema, {
        ...recorded,
        data: {...recorded.data, pagePoints: [{series: 0, index: 0}]}
      })
    ).toBe(false);
  });

  test('records a Plotly figure and its first data page without live capabilities', () => {
    const figureJson = '{"data":[{"type":"scatter","x":[1],"y":[8]}],"layout":{}}';
    const display = v.parse(displayValueSchema, {
      kind: 'plotly',
      figureJson,
      plotlyVersion: '4.1.1',
      alt: 'Values',
      inkColors: {ink: '#111', grid: '#ddd'},
      pick: PLOT_PICK,
      data: {
        columns: [{name: 'value', align: 'end'}],
        rows: [['8']],
        rowCount: 40,
        tableId: 9,
        pagePoints: [{series: 0, index: 0}]
      }
    });
    const recorded = computeRecordedDisplay(display);

    expect(recorded).toEqual({
      kind: 'plotly',
      figureJson,
      plotlyVersion: '4.1.1',
      alt: 'Values',
      inkColors: {ink: '#111', grid: '#ddd'},
      data: {columns: [{name: 'value', align: 'end'}], rows: [['8']], rowCount: 40}
    });
    expect(v.is(recordedFigureValueSchema, recorded)).toBe(true);
    expect(v.is(recordedFigureValueSchema, display)).toBe(false);
    expect(v.is(recordedFigureValueSchema, {...recorded, pick: PLOT_PICK})).toBe(false);
    if (recorded.kind !== 'plotly' || recorded.data === undefined) {
      throw new Error('The record lost its chart data.');
    }
    expect(v.is(recordedFigureValueSchema, {...recorded, data: {...recorded.data, tableId: 9}})).toBe(false);
    expect(v.is(recordedFigureValueSchema, {...recorded, data: {...recorded.data, pagePoints: []}})).toBe(
      false
    );
  });

  test('bounds Plotly drawing and metadata in live and recorded figures', () => {
    const figure = {kind: 'plotly', figureJson: '{"data":[],"layout":{}}', plotlyVersion: '4.1.1'};
    for (const invalid of [
      {...figure, figureJson: 'x'.repeat(FIGURE_CAPS.plotly.length + 1)},
      {...figure, plotlyVersion: 'x'.repeat(MAX_TEXT_LENGTH + 1)},
      {...figure, alt: 'x'.repeat(MAX_TEXT_LENGTH + 1)},
      {...figure, inkColors: {ink: 'x'.repeat(MAX_TEXT_LENGTH + 1), grid: ''}},
      {...figure, inkColors: {ink: '', grid: 'x'.repeat(MAX_TEXT_LENGTH + 1)}},
      {...figure, dataError: 'x'.repeat(MAX_TEXT_LENGTH + 1)}
    ]) {
      expect(v.is(displayValueSchema, invalid)).toBe(false);
      expect(v.is(recordedFigureValueSchema, invalid)).toBe(false);
    }
  });

  test('keeps raw first-page data but cannot turn it into a live table or a whole-table asset', () => {
    const display: DisplayValue = {
      kind: 'table',
      columns: [
        {name: '__proto__', align: 'start'},
        {name: '', align: 'end'}
      ],
      rows: [['first', '3']],
      rowCount: 20,
      tableId: 9,
      selection: {mode: 'many', key: '__proto__'},
      pageRowIds: ['first']
    };
    const recorded = computeRecordedDisplay(display);

    expect(recorded).toEqual({
      kind: 'table',
      columns: [
        {name: '__proto__', align: 'start'},
        {name: '', align: 'end'}
      ],
      rows: [['first', '3']],
      rowCount: 20,
      selection: {mode: 'many', key: '__proto__'},
      pageRowIds: ['first']
    });
    expect(v.is(recordedDisplayValueSchema, display)).toBe(false);
    expect(v.is(recordedFigureValueSchema, recorded)).toBe(false);
  });
});

test('a saved picture cropped to its captures names a height for each width, so the page never crops past it', () => {
  const figure = {kind: 'figure', hash: 'a'.repeat(64)};
  const image = {hash: 'b'.repeat(64), description: 'Saved figure', widths: [356, 734, 926]};
  expect(v.is(deferredRecordedFigureSchema, {...figure, image: {...image, heights: [232, 468, 588]}})).toBe(
    true
  );
  expect(v.is(deferredRecordedFigureSchema, {...figure, image: {...image, heights: [232, 468]}})).toBe(false);
});
