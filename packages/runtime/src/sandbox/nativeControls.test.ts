import {markCalendarDate} from '@typerionlabs/format/temporal';
import {expect, test} from 'vite-plus/test';

import {createControls} from '#/sandbox/controls.ts';
import {createControlSession, makeControl} from '#/sandbox/controlSession.ts';
import {createNativeControls} from '#/sandbox/nativeControls.ts';
import {attachTableColumns} from '#/sandbox/tableColumns.ts';
import type {ControlSnapshot, ControlValue, NativeValueControl} from '#/schemas/controls.ts';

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

test.each<{
  kind: NativeValueControl['kind'];
  options: Record<string, unknown>;
  edited: Record<string, unknown>;
  move: ControlValue;
}>([
  {kind: 'slider', options: {min: 0, max: 10, value: 2}, edited: {value: 3}, move: 8},
  {kind: 'slider', options: {min: 0, max: 10, value: [2, 4]}, edited: {value: [3, 5]}, move: [6, 8]},
  {kind: 'number', options: {value: 2}, edited: {value: 3}, move: 8},
  {kind: 'text', options: {value: 'a'}, edited: {value: 'b'}, move: 'reader'},
  {kind: 'date', options: {value: '2026-01-01'}, edited: {value: '2026-02-01'}, move: '2026-03-01'},
  {
    kind: 'date',
    options: {value: ['2026-01-01', '2026-01-02']},
    edited: {value: ['2026-02-01', '2026-02-02']},
    move: ['2026-03-01', '2026-03-02']
  },
  {
    kind: 'datetime',
    options: {value: '2026-01-01T09:00'},
    edited: {value: '2026-02-01T09:00'},
    move: '2026-03-01T09:00'
  },
  {kind: 'color', options: {value: '#112233'}, edited: {value: '#445566'}, move: '#778899'},
  {kind: 'choice', options: {value: 'a', options: ['a', 'b', 'c']}, edited: {value: 'b'}, move: 'c'},
  {
    kind: 'multiselect',
    options: {value: ['a'], options: ['a', 'b', 'c']},
    edited: {value: ['b']},
    move: ['c']
  },
  {kind: 'toggle', options: {value: false}, edited: {value: true}, move: false},
  {
    kind: 'play',
    options: {autoplay: false, duration: 10},
    edited: {autoplay: true},
    move: {isPlaying: false, seconds: 4}
  }
])(
  'approved default-change policy matches native and TypeScript $kind controls',
  ({kind, options, edited, move}) => {
    const first = createControlSession('controls', []);
    makeControl(createControls(first.placer), kind, options);
    first.endBody();
    first.finish({});
    first.setControl(0, move);
    const kept = first.keep();
    const unchanged = createNativeControls(kept).make(kind, 0, 0, options);
    const changed = createNativeControls(kept).make(kind, 0, 0, {...options, ...edited});
    const fresh = createNativeControls([]).make(kind, 0, 0, {...options, ...edited});
    expect(changed).toEqual(fresh);
    if (kind === 'play') {
      expect(unchanged).toEqual({kind: 'play', value: 4});
    } else if (kind !== 'datetime') {
      expect(unchanged).toEqual({kind: first.read(0)?.kind, value: move});
    } else {
      expect(unchanged).toMatchObject({kind: 'datetime', wallClock: move});
    }
    const rerun = createControlSession('controls', kept);
    makeControl(createControls(rerun.placer), kind, {...options, ...edited});
    rerun.endBody();
    rerun.finish({});
    const native = createControlSession('controls', kept, 'native');
    native.endBody();
    native.acceptNative([], [{kind, id: 0, options: {...options, ...edited}}]);
    expect(native.read(0)).toEqual(rerun.read(0));
  }
);

test.each<{
  kind: 'slider' | 'number';
  value: number | readonly [number, number];
  move: ControlValue;
}>([
  {kind: 'slider', value: 2, move: 6},
  {kind: 'slider', value: [2, 4], move: [6, 6]},
  {kind: 'number', value: 2, move: 6}
])('approved default-change policy retains valid $kind values on step-only edits', ({kind, value, move}) => {
  const options = {min: 0, max: 10, step: 2, value};
  const first = createControlSession('controls', []);
  makeControl(createControls(first.placer), kind, options);
  first.endBody();
  first.finish({});
  first.setControl(0, move);
  const kept = first.keep();
  const edited = {...options, step: 3};
  const rerun = createControlSession('controls', kept);
  makeControl(createControls(rerun.placer), kind, edited);
  expect(rerun.read(0)).toMatchObject({value: move});
  expect(createNativeControls(kept).make(kind, 0, 0, edited)).toMatchObject({value: move});
});

test('published controls keep reader choices when computed defaults or bounds change', () => {
  const first = createControlSession('controls', []);
  createControls(first.placer).slider({min: 0, max: 10, value: 2});
  first.endBody();
  first.finish({});
  first.setControl(0, 8);
  const next = createControlSession('controls', first.keep(), 'body', 'reader');
  expect(createControls(next.placer).slider({min: 0, max: 6, value: 3}).get()).toBe(6);
  const reader = createControlSession('controls', first.keep(), 'native', 'reader');
  const options = {min: 0, max: 6, value: 3};
  expect(createNativeControls(reader.nativeStarts()).make('slider', 0, 0, options)).toEqual({
    kind: 'slider',
    value: 6
  });
  reader.endBody();
  reader.acceptNative([], [{kind: 'slider', id: 0, options}]);
  expect(reader.read(0)).toMatchObject({kind: 'slider', value: 6});
});
