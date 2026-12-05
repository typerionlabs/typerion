import {markCalendarDate} from '@typerionlabs/format/temporal';
import {expect, test} from 'vite-plus/test';

import {createNativeControls} from '#/sandbox/nativeControls.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import type {ControlSnapshot} from '#/schemas/controls.ts';

const columns = [{name: 'day', type: 'date', hasBlank: false}] as const;
const figure = {
  kind: 'plotly',
  figureJson: JSON.stringify({data: [{x: [1, 2]}]}),
  plotlyVersion: '3.0.0'
} as const;
const rows = attachTableColumns(
  [{day: markCalendarDate(new Date('2025-01-01'))}, {day: markCalendarDate(new Date('2025-01-02'))}],
  columns
);
const source = {kind: 'plotly', traces: [{rowCount: 2, xField: 'day'}]} as const;

function kept(pick: ControlSnapshot['value']): readonly ControlSnapshot[] {
  return [{kind: 'chartPick', id: 0, label: 'Day', exportName: undefined, value: pick}];
}

test('restores a kept point and records only the native intent', () => {
  const pick = [{kind: 'point', point: {series: 0, index: 1}}] as const;
  const controls = createNativeControls(kept({bindingId: 'old', pick}));
  const start = controls.make('chartPick', 0, 0, {pick: 'point', label: 'Day', figure, rows, source});
  expect(start).toEqual({
    kind: 'chartPick',
    value: {pick, columns, axes: [{kind: 'point', channel: 'point', title: 'Day'}]}
  });
  expect(controls.calls()).toEqual([
    {kind: 'chartPick', id: 0, options: {pick: 'point', label: 'Day'}, source}
  ]);
  const captured = controls.readChart();
  expect(captured?.table.rows).toEqual([{day: '2025-01-01'}, {day: '2025-01-02'}]);
  expect(readTableColumns(captured?.table.rows ?? [])).toEqual(columns);
});

test('clamps kept points to current rows and retains typed metadata on an empty source', () => {
  const pick = [
    {
      kind: 'points',
      points: [
        {series: 0, index: 1},
        {series: 0, index: 4}
      ]
    }
  ] as const;
  const controls = createNativeControls(kept({bindingId: 'old', pick}));
  expect(controls.make('chartPick', 0, 0, {pick: 'points', label: 'Day', figure, rows, source})).toEqual({
    kind: 'chartPick',
    value: {
      pick: [{kind: 'points', points: [{series: 0, index: 1}]}],
      columns,
      axes: [{kind: 'points', channel: 'points', title: 'Day'}]
    }
  });
  const empty = createNativeControls([]);
  const emptyRows = attachTableColumns([], columns);
  const emptyFigure = {...figure, figureJson: JSON.stringify({data: [{x: []}]})};
  expect(
    empty.make('chartPick', 0, 0, {
      pick: 'points',
      figure: emptyFigure,
      rows: emptyRows,
      source: {kind: 'plotly', traces: [{rowCount: 0, xField: 'day'}]}
    })
  ).toEqual({
    kind: 'chartPick',
    value: {pick: [{kind: 'all'}], columns, axes: [{kind: 'points', channel: 'points', title: 'Points'}]}
  });
});

test('refuses a second chart without replacing the captured first chart', () => {
  const controls = createNativeControls([]);
  controls.make('chartPick', 0, 0, {pick: 'point', figure, rows, source});
  const captured = controls.readChart();
  expect(() => controls.make('chartPick', 1, 0, {pick: 'point', figure, rows, source})).toThrow();
  expect(controls.calls()).toHaveLength(1);
  expect(controls.readChart()).toEqual(captured);
});
