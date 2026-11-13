import {describe, expect, test} from 'vite-plus/test';

import {
  checkMovesLegendUnder,
  computeFigureInPage,
  computePlotlyLayout,
  computePlotlyName,
  computePlotlyTitle
} from '#/sandbox/display/plotlyModel.ts';
import type {ChartLook} from '#/sandbox/display/plotlyModel.ts';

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

describe('Plotly figure model', () => {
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

  test('recolors native sentinel inks without copying unchanged numeric data', () => {
    const values = [1, 2, 3];
    const encoded = {dtype: 'f4', bdata: 'AACAPwAAAEA='};
    const figure = {
      data: [{x: values, y: encoded, marker: {color: 'sentinel-ink'}, line: {color: 'blue'}}],
      layout: {font: {family: '', color: 'sentinel-ink'}, xaxis: {gridcolor: 'sentinel-grid'}}
    };
    const result = computeFigureInPage(figure, {ink: 'sentinel-ink', grid: 'sentinel-grid'}, look);
    expect(result.data[0]?.marker.color).toBe(look.ink);
    expect(result.layout).toEqual({
      font: {family: look.font, color: look.ink},
      xaxis: {gridcolor: look.grid}
    });
    expect(result.data[0]?.x).toBe(values);
    expect(result.data[0]?.y).toBe(encoded);
    expect(result.data[0]?.line).toBe(figure.data[0]?.line);
    expect(figure.data[0]?.marker.color).toBe('sentinel-ink');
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

  test('authored scene axes keep their own ink and labels', () => {
    const drawn = computePlotlyLayout(
      {scene: {xaxis: {gridcolor: 'orange', title: 'Distance'}}},
      {...look, isCoarse: true},
      []
    );
    expect(drawn.scene).toMatchObject({
      xaxis: {gridcolor: 'orange', title: 'Distance', color: look.ink}
    });
  });
});
