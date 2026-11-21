import {expect, test} from 'vite-plus/test';

import {createChartPick} from '#/sandbox/chartSelection.ts';
import {createControlSession} from '#/sandbox/controlSession.ts';
import {prepareNativeChart, readNativeChart} from '#/sandbox/nativeChart.ts';

const figure = {
  kind: 'plotly',
  figureJson: JSON.stringify({data: [{x: [1, 2]}, {type: 'pie', labels: ['a']}]}),
  plotlyVersion: '3.0.0'
} as const;
const rows = [{x: 1}, {x: 2}, {label: 'a'}];
const raw = {
  pick: 'point',
  figure,
  rows,
  source: {
    kind: 'plotly',
    traces: [
      {rowCount: 2, xField: 'x'},
      {rowCount: 1, xField: 'label'}
    ]
  }
} as const;

test('requires the actual figure, complete rows, and exact per-trace counts', () => {
  expect(() => prepareNativeChart(0, {...raw, rows: rows.slice(0, 2)})).toThrow();
  expect(() =>
    prepareNativeChart(0, {...raw, source: {kind: 'plotly', traces: [{rowCount: 1}, {rowCount: 2}]}})
  ).toThrow();
  expect(() => prepareNativeChart(0, {...raw, source: {kind: 'plotly', traces: [{rowCount: 3}]}})).toThrow();
  expect(() => prepareNativeChart(0, {...raw, figure: {...figure, figureJson: '{}'}})).toThrow();
  expect(() => prepareNativeChart(0, {...raw, source: {kind: 'svg', axes: []}})).toThrow();
  expect(() => prepareNativeChart(0, {...raw, source: {...raw.source, bindingId: 'forged'}})).toThrow();
  expect(() =>
    prepareNativeChart(0, {
      ...raw,
      source: {
        kind: 'plotly',
        traces: [
          {rowCount: 2, xField: 'missing'},
          {rowCount: 1, xField: 'label'}
        ]
      }
    })
  ).toThrow();
  expect(() =>
    prepareNativeChart(0, {
      ...raw,
      source: {
        kind: 'plotly',
        traces: [
          {rowCount: 2, xField: 'label'},
          {rowCount: 1, xField: 'label'}
        ]
      }
    })
  ).toThrow();
});

test('rejects missing backing, independent selection, and worker-owned figure authority', () => {
  const chart = prepareNativeChart(0, raw);
  expect(() => readNativeChart(chart.call, undefined, chart.table)).toThrow();
  expect(() => readNativeChart(chart.call, figure, undefined)).toThrow();
  expect(() => readNativeChart(chart.call, figure, {...chart.table, selection: {mode: 'many'}})).toThrow();
  expect(() =>
    prepareNativeChart(0, {
      ...raw,
      figure: {
        ...figure,
        pick: {
          controlId: 0,
          bindingId: 'forged',
          channels: ['point'],
          axes: [{kind: 'point', channel: 'point', title: 'Point'}]
        }
      }
    })
  ).toThrow();
});

test('uses captured native rows and rejects stale or foreign selection authority', async () => {
  const chart = prepareNativeChart(0, raw);
  const session = createControlSession('native', []);
  const state = {current: true};
  const binding = createChartPick({
    placer: session.placer,
    bindingId: 'current',
    source: chart.source,
    options: chart.call.options,
    readIsCurrent: () => state.current
  });
  await binding.ready;
  session.endBody();
  session.finish({chosen: binding.value});
  const pick = [{kind: 'point', point: {series: 0, index: 2}}] as const;
  expect(session.setControl(0, {bindingId: 'foreign', pick})).toBe(false);
  expect(session.setControl(0, {bindingId: 'current', pick})).toBe(true);
  expect(binding.value.get()).toMatchObject({isPicked: true, row: {label: 'a'}, x: 'a'});
  state.current = false;
  expect(session.setControl(0, {bindingId: 'current', pick: [{kind: 'all'}]})).toBe(false);
  binding.dispose();
});

test('SVG country picks keep row identity and reject incomplete projection metadata', async () => {
  const svg = {
    pick: 'points',
    figure: {
      kind: 'svg',
      markup: '<svg></svg>',
      marks: [{x: 10, y: 20, lines: ['country: Brazil']}]
    },
    rows: [{country: 'Brazil', population: 211049527}],
    source: {kind: 'svg', rowCount: 1, xField: 'country'}
  } as const;
  const chart = prepareNativeChart(0, svg);
  const session = createControlSession('map', []);
  const binding = createChartPick({
    placer: session.placer,
    bindingId: 'map',
    source: chart.source,
    options: chart.call.options,
    readIsCurrent: () => true
  });
  await binding.ready;
  session.endBody();
  session.finish({picked: binding.value});
  session.setControl(0, {bindingId: 'map', pick: [{kind: 'points', points: [{series: 0, index: 0}]}]});
  expect(binding.value.get()).toMatchObject({rows: [{country: 'Brazil', population: 211049527}]});
  expect(() => prepareNativeChart(0, {...svg, rows: [...svg.rows, {country: 'France'}]})).toThrow();
  expect(() => prepareNativeChart(0, {...svg, figure: {...svg.figure, marks: []}})).toThrow();
  expect(() => prepareNativeChart(0, {...svg, source: {...svg.source, xField: 'missing'}})).toThrow();
  binding.dispose();
});
