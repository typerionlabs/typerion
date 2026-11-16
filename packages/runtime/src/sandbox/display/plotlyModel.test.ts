import {describe, expect, test} from 'vite-plus/test';

import {
  checkMovesLegendUnder,
  computePlotlyAxes,
  computePlotlyLayoutInPage,
  computePlotlyLayout,
  computePlotlyName,
  computePlotlyTitle
} from '#/sandbox/display/plotlyModel.ts';
import type {ChartLook} from '#/sandbox/display/plotlyModel.ts';

/*
 * Constants.
 */

const look: ChartLook = {
  font: 'Page font',
  ink: 'rgb(20, 40, 60)',
  grid: 'rgb(100, 110, 120)',
  isNarrow: false,
  version: '4.1.1',
  isCoarse: false,
  pickChannels: undefined,
  accent: 'rgb(1, 2, 3)',
  width: 200,
  measureText: text => text.length * 10
};

/*
 * Tests.
 */

describe('Plotly figure model', () => {
  test('axis picks read typed arrays, template titles and date words without including other subplots', () => {
    const bytes = new Float64Array([2, 8]);
    const bdata = btoa(String.fromCharCode(...new Uint8Array(bytes.buffer)));
    expect(
      computePlotlyAxes(
        [
          {x: {dtype: 'f8', bdata}, y: ['2025-01-01', '2025-01-03']},
          {x: [-100, 100], xaxis: 'x2'}
        ],
        {template: {layout: {xaxis: {title: {text: 'Distance'}}}}},
        ['x', 'y']
      )
    ).toEqual([
      {channel: 'x', kind: 'number', title: 'Distance', extent: [2, 8]},
      {
        channel: 'y',
        kind: 'time',
        title: 'y',
        extent: [Date.UTC(2025, 0, 1), Date.UTC(2025, 0, 3)],
        isDays: true
      }
    ]);
    expect(() => computePlotlyAxes([{type: 'pie', values: [1]}], {}, ['x'])).toThrow(TypeError);
  });

  test('color picks read distinct named series in trace order and refuse unnamed figures', () => {
    expect(
      computePlotlyAxes([{name: 'B'}, {name: 'A'}, {name: 'B'}, {}], {legend: {title: {text: 'Kind'}}}, [
        'color'
      ])
    ).toEqual([
      {channel: 'color', kind: 'category', title: 'Kind', categories: ['B', 'A'], isOrdered: false}
    ]);
    expect(() => computePlotlyAxes([{x: [1], y: [2]}], {}, ['color'])).toThrow('needs named Plotly series');
  });

  test('wraps at the available paper width while preserving authored title and margin options', () => {
    const title = {
      text: 'alpha beta',
      xref: 'paper',
      x: 0.5,
      xanchor: 'center',
      font: {size: 20, family: 'Author font', color: 'purple'},
      pad: {b: 7}
    };
    const layout = {title, margin: {l: 40, r: 40, b: 30}};
    expect(computePlotlyTitle(layout, {...look, width: 196})).toEqual({text: 'alpha beta', extraHeight: 0});
    expect(computePlotlyTitle(layout, {...look, width: 195})).toEqual({
      text: 'alpha<br>beta',
      extraHeight: 26
    });
    const drawn = computePlotlyLayout(layout, {...look, width: 195}, []);
    expect(drawn.title).toMatchObject({...title, text: 'alpha<br>beta'});
    expect(drawn.margin).toMatchObject({l: 40, r: 40, b: 30});
  });

  test('uses the title anchor and position to determine the space available', () => {
    const margin = {l: 20, r: 20};
    const title = {text: 'alpha beta', xref: 'paper', x: 0.25};
    expect(computePlotlyTitle({margin, title: {...title, xanchor: 'left'}}, look)?.text).toBe('alpha beta');
    expect(computePlotlyTitle({margin, title: {...title, xanchor: 'center'}}, look)?.text).toBe(
      'alpha<br>beta'
    );
  });

  test('reserves space for a wrapped narrow title and moves only an unplaced legend', () => {
    const layout = {title: 'alpha beta gamma', legend: {font: {size: 12}}};
    const narrow = {...look, width: 120, isNarrow: true};
    const wide = {...look, width: 400};
    const narrowTitle = computePlotlyTitle(layout, narrow);
    const wideTitle = computePlotlyTitle(layout, wide);
    expect(narrowTitle?.extraHeight).toBeGreaterThan(wideTitle?.extraHeight ?? 0);
    const narrowLayout = computePlotlyLayout(layout, narrow, []);
    const wideLayout = computePlotlyLayout(layout, wide, []);
    expect(narrowLayout.margin).toMatchObject({t: 60 + (narrowTitle?.extraHeight ?? 0)});
    expect(wideLayout.margin).toMatchObject({t: 60});
    expect(checkMovesLegendUnder(layout, narrow)).toBe(true);
    expect(narrowLayout.legend).toMatchObject({orientation: 'h', yref: 'container', font: {size: 12}});
    const placed = {legend: {orientation: 'v', x: 0.8, y: 0.5}};
    expect(checkMovesLegendUnder(placed, narrow)).toBe(false);
    expect(computePlotlyLayout(placed, narrow, []).legend).toEqual(placed.legend);
  });

  test('recolors layout inks without changing native template data or numeric arrays', () => {
    const values = [1, 2, 3];
    const template = {data: {scatter: [{marker: {color: 'sentinel-ink'}}]}};
    const colorscale = [
      [0, 'sentinel-ink'],
      [1, 'white']
    ];
    const layout = {
      font: {family: '', color: 'sentinel-ink'},
      xaxis: {gridcolor: 'sentinel-grid', range: values},
      colorway: ['sentinel-ink'],
      coloraxis: {colorscale},
      template
    };
    const result = computePlotlyLayoutInPage(layout, {ink: 'sentinel-ink', grid: 'sentinel-grid'}, look);
    expect(result.font).toEqual({family: look.font, color: look.ink});
    expect(result.xaxis.gridcolor).toBe(look.grid);
    expect(result.xaxis.range).toBe(values);
    expect(result.template).toBe(template);
    expect(result.colorway).toEqual(['sentinel-ink']);
    expect(result.coloraxis.colorscale).toBe(colorscale);
    expect(layout.font.color).toBe('sentinel-ink');
  });

  test('names Sankey endpoints from encoded numeric arrays', () => {
    const traces = [
      {
        type: 'sankey',
        node: {label: ['Coal', 'Power', 'Homes']},
        link: {source: {dtype: 'u1', bdata: 'AAE='}, target: {dtype: 'u1', bdata: 'AQI='}}
      }
    ];
    expect(computePlotlyName({}, undefined, traces)).toBe('Sankey from Coal, Power to Power, Homes');
    expect(computePlotlyName({}, 'Energy flows', traces)).toBe('Energy flows');
  });

  test('inherits template title geometry while explicit nested layout options still win', () => {
    const template = {
      layout: {
        title: {
          text: 'alpha beta',
          xref: 'paper',
          x: 0.5,
          xanchor: 'center',
          font: {size: 20, family: 'Author font'}
        },
        margin: {l: 40, r: 40, b: 30}
      }
    };
    const layout = {template, title: {font: {color: 'purple'}}};
    const drawn = computePlotlyLayout(layout, {...look, width: 195}, []);
    expect(drawn.title).toMatchObject({
      text: 'alpha<br>beta',
      font: {size: 20, family: 'Author font', color: 'purple'}
    });
    expect(drawn.margin).toMatchObject({l: 40, r: 40, b: 30});
    expect(computePlotlyName(layout, undefined, [])).toBe('alpha beta');
  });
});
