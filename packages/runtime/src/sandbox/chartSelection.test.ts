import {expect, test} from 'vite-plus/test';

import {captureSourceRows, createChartPick} from '#/sandbox/chartSelection.ts';
import {createControlSession} from '#/sandbox/controlSession.ts';
import {computeVegaAxes} from '#/sandbox/display/vegaAxes.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';

/*
 * Tests.
 */

test('captures named source order and retains authored row identities and columns', () => {
  const columns = [{name: '__row', type: 'text', hasBlank: false}] as const;
  const first = {__row: 'same'};
  const second = {__row: 'same'};
  const rows = attachTableColumns([first, second], columns);
  const captured = captureSourceRows({data: {name: 'source'}, datasets: {source: rows}});
  expect(captured).not.toBe(rows);
  expect(captured?.[0]).toBe(first);
  expect(captured?.[1]).toBe(second);
  expect(readTableColumns(captured ?? [])).toEqual(columns);
  expect(captureSourceRows({data: {url: 'data.csv'}})).toBeUndefined();
});

test('restores a point into the new rows but rejects retired and foreign figure moves', async () => {
  const rows = [
    {day: '2025-01-01', high: 3},
    {day: '2025-01-02', high: 7}
  ];
  const session = createControlSession('weather', []);
  const first = createChartPick({
    placer: session.placer,
    bindingId: 'first',
    source: {
      kind: 'spec',
      spec: {data: {values: rows}, encoding: {x: {field: 'day'}}},
      specJson: JSON.stringify({data: {values: rows}, encoding: {x: {field: 'day'}}})
    },
    options: {pick: 'point', label: 'Day'},
    readIsCurrent: () => true
  });
  await first.ready;
  session.endBody();
  session.finish({chosen: first.value});
  expect(
    session.setControl(0, {bindingId: 'foreign', pick: [{kind: 'point', point: {series: 0, index: 1}}]})
  ).toBe(false);
  expect(first.value.get()).toMatchObject({isPicked: false, row: undefined});
  expect(
    session.setControl(0, {bindingId: 'first', pick: [{kind: 'point', point: {series: 0, index: 1}}]})
  ).toBe(true);
  expect(first.value.get()).toMatchObject({isPicked: true, row: rows[1], x: '2025-01-02'});
  const kept = session.keep();
  first.dispose();
  expect(session.setControl(0, {bindingId: 'first', pick: [{kind: 'all'}]})).toBe(false);

  const changed = [
    {day: '2025-01-03', high: 10},
    {day: '2025-01-04', high: 20}
  ];
  const nextSession = createControlSession('weather', kept);
  const next = createChartPick({
    placer: nextSession.placer,
    bindingId: 'next',
    source: {
      kind: 'spec',
      spec: {data: {values: changed}, encoding: {x: {field: 'day'}}},
      specJson: JSON.stringify({data: {values: changed}, encoding: {x: {field: 'day'}}})
    },
    options: {pick: 'point', label: 'Day'},
    readIsCurrent: () => true
  });
  await next.ready;
  nextSession.endBody();
  nextSession.finish({chosen: next.value});
  expect(next.value.get()).toMatchObject({isPicked: true, row: changed[1], x: '2025-01-04'});
  expect(nextSession.setControl(0, {bindingId: 'first', pick: [{kind: 'all'}]})).toBe(false);
  expect(
    nextSession.setControl(0, {bindingId: 'next', pick: [{kind: 'point', point: {series: 0, index: 2}}]})
  ).toBe(false);
  expect(next.value.get()).toMatchObject({isPicked: true, row: changed[1]});
  next.dispose();
});

test('an empty points pick retains the source columns needed by SQL', async () => {
  const columns = [{name: 'day', type: 'date', hasBlank: false}] as const;
  const rows = attachTableColumns([], columns);
  const session = createControlSession('empty', []);
  const binding = createChartPick({
    placer: session.placer,
    bindingId: 'empty',
    source: {kind: 'spec', spec: {data: {values: rows}}, specJson: JSON.stringify({data: {values: rows}})},
    options: {pick: 'points'},
    readIsCurrent: () => true
  });
  await binding.ready;
  const picked = binding.value.get() as {readonly rows: readonly unknown[]};
  expect(readTableColumns(picked.rows)).toEqual(columns);
  binding.dispose();
});

test('point picks retain captured row order and source dates after the author reorders the array', async () => {
  const first = {day: new Date('2025-01-01'), value: 1};
  const rows = [first, {day: new Date('2025-01-02'), value: 2}];
  const spec = {data: {values: rows}, encoding: {x: {field: 'day'}}};
  const session = createControlSession('source', []);
  const binding = createChartPick({
    placer: session.placer,
    bindingId: 'captured',
    source: {kind: 'spec', spec, specJson: JSON.stringify(spec)},
    options: {pick: 'point'},
    readIsCurrent: () => true
  });
  rows.reverse();
  await binding.ready;
  session.endBody();
  session.finish({chosen: binding.value});
  expect(
    session.setControl(0, {bindingId: 'captured', pick: [{kind: 'point', point: {series: 0, index: 0}}]})
  ).toBe(true);
  const picked = binding.value.get() as {readonly row: unknown; readonly x: unknown};
  expect(picked.row).toBe(first);
  expect(picked.x).toEqual(first.day);
  binding.dispose();
});

test('points preserve captured row identities, order, and column metadata', async () => {
  const columns = [{name: 'value', type: 'number', hasBlank: false}] as const;
  const rows = attachTableColumns([{value: 1}, {value: 2}, {value: 3}], columns);
  const session = createControlSession('points', []);
  const binding = createChartPick({
    placer: session.placer,
    bindingId: 'points',
    source: {kind: 'spec', spec: {data: {values: rows}}, specJson: JSON.stringify({data: {values: rows}})},
    options: {pick: 'points'},
    readIsCurrent: () => true
  });
  await binding.ready;
  session.endBody();
  session.finish({chosen: binding.value});
  expect(
    session.setControl(0, {
      bindingId: 'points',
      pick: [
        {
          kind: 'points',
          points: [
            {series: 0, index: 2},
            {series: 0, index: 0}
          ]
        }
      ]
    })
  ).toBe(true);
  const picked = binding.value.get() as {readonly rows: readonly unknown[]};
  expect(picked.rows).toHaveLength(2);
  expect(picked.rows[0]).toBe(rows[0]);
  expect(picked.rows[1]).toBe(rows[2]);
  expect(readTableColumns(picked.rows)).toEqual(columns);
  binding.dispose();
});

test('retains category authority independently of the discovered domain', async () => {
  const rows = [{category: 'a'}, {category: 'b'}];
  const spec = {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    data: {values: rows},
    mark: 'bar',
    encoding: {x: {field: 'category', type: 'nominal', title: 'Original'}}
  };
  const specJson = JSON.stringify(spec);
  const discovered = await computeVegaAxes(specJson, ['x']);
  const axis = discovered[0];
  if (axis?.kind !== 'category') {
    throw new Error('Expected a category axis.');
  }
  const session = createControlSession('category', []);
  const binding = createChartPick({
    placer: session.placer,
    bindingId: 'category',
    source: {kind: 'spec', spec, specJson},
    options: {pick: 'x', label: 'Named'},
    readIsCurrent: () => true
  });
  await binding.ready;
  session.endBody();
  session.finish({chosen: binding.value});
  expect(binding.displayPick.axes[0]).toMatchObject({
    kind: 'category',
    title: 'Named',
    categories: ['a', 'b']
  });

  (axis.categories as string[])[0] = 'changed';
  expect(
    session.setControl(0, {bindingId: 'category', pick: [{kind: 'categories', categories: ['changed']}]})
  ).toBe(false);
  expect(
    session.setControl(0, {bindingId: 'category', pick: [{kind: 'categories', categories: ['a']}]})
  ).toBe(true);
  expect(binding.displayPick.axes[0]).toMatchObject({title: 'Named', categories: ['a', 'b']});
  binding.dispose();
});

test('independent color domains admit every view and keep the first swatch for shared values', async () => {
  const views = [
    {
      data: {
        values: [
          {name: 'Left A', group: 'A', value: 1},
          {name: 'Left B', group: 'B', value: 2}
        ]
      },
      mark: 'point',
      encoding: {
        x: {field: 'value', type: 'quantitative'},
        color: {field: 'group', type: 'nominal', scale: {domain: ['A', 'B'], range: ['red', 'blue']}}
      }
    },
    {
      data: {
        values: [
          {name: 'Right C', group: 'C', value: 3},
          {name: 'Right A', group: 'A', value: 4},
          {name: 'Right D', group: 'D', value: 5}
        ]
      },
      mark: 'point',
      encoding: {
        x: {field: 'value', type: 'quantitative'},
        color: {
          field: 'group',
          type: 'nominal',
          scale: {domain: ['C', 'A', 'D'], range: ['green', 'orange', 'purple']},
          legend: {values: ['C', 'A']}
        }
      }
    }
  ];
  const spec = {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    hconcat: views,
    resolve: {scale: {color: 'independent'}}
  };
  const session = createControlSession('independent', []);
  const binding = createChartPick({
    placer: session.placer,
    bindingId: 'independent',
    source: {kind: 'spec', spec, specJson: JSON.stringify(spec)},
    options: {pick: 'color'},
    readIsCurrent: () => true
  });
  try {
    await binding.ready;
    session.endBody();
    session.finish({chosen: binding.value});
    expect(binding.displayPick.axes[0]).toMatchObject({
      categories: ['A', 'B', 'C', 'D'],
      colors: ['red', 'blue', 'green', 'purple']
    });
    expect(
      session.setControl(0, {
        bindingId: 'independent',
        pick: [{kind: 'categories', categories: ['A']}]
      })
    ).toBe(true);
    const picked = binding.value.get() as {contains: (value: unknown) => boolean};
    expect(
      views.map(view => view.data.values.filter(row => picked.contains(row.group)).map(row => row.name))
    ).toEqual([['Left A'], ['Right A']]);
    expect(
      session.setControl(0, {
        bindingId: 'independent',
        pick: [{kind: 'categories', categories: ['A', 'C']}]
      })
    ).toBe(true);
    expect(binding.value.get()).toMatchObject({categories: ['A', 'C']});
  } finally {
    binding.dispose();
  }
});

test.each([
  {
    name: 'midnight timestamps',
    isDays: false,
    spec: {
      data: {values: [{at: '2026-11-03T00:00:00Z'}, {at: '2026-11-04T00:00:00Z'}]},
      mark: 'point',
      encoding: {x: {field: 'at', type: 'temporal', scale: {type: 'utc', nice: false}}}
    }
  },
  {
    name: 'calendar rows inherited from a named dataset',
    isDays: true,
    spec: {
      data: {name: 'days'},
      datasets: {days: [{at: null}, {at: '2026-11-03'}, {at: '2026-11-04'}]},
      layer: [
        {
          mark: 'point',
          encoding: {x: {field: 'at', type: 'temporal', scale: {type: 'utc', nice: false}}}
        }
      ]
    }
  },
  {
    name: 'a layer replacing calendar rows with timestamps',
    isDays: false,
    spec: {
      data: {values: [{at: '2026-11-03'}, {at: '2026-11-04'}]},
      layer: [
        {
          data: {values: [{at: '2026-11-03T00:00:00Z'}, {at: '2026-11-04T00:00:00Z'}]},
          mark: 'point',
          encoding: {x: {field: 'at', type: 'temporal', scale: {type: 'utc', nice: false}}}
        }
      ]
    }
  },
  {
    name: 'clock units derived from calendar rows',
    isDays: false,
    spec: {
      data: {values: [{at: '2026-11-03'}, {at: '2026-11-04'}]},
      mark: 'point',
      encoding: {
        x: {field: 'at', type: 'temporal', timeUnit: 'utchours', scale: {type: 'utc', nice: false}}
      }
    }
  }
])('retains temporal kind for $name', async ({spec, isDays}) => {
  const axes = await computeVegaAxes(JSON.stringify(spec), ['x']);
  expect(axes).toMatchObject([{kind: 'time', isDays}]);
});
