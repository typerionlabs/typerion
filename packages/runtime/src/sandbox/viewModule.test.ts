import {describe, expect, test} from 'vite-plus/test';

import {queryTableData} from '#/lib/tableQuery.ts';
import {createCellFace} from '#/sandbox/cellFace.ts';
import type {CellFace} from '#/sandbox/cellFace.ts';
import {createChartPick} from '#/sandbox/chartSelection.ts';
import {createControlSession} from '#/sandbox/controlSession.ts';
import {effect, signal} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import {createViewModule} from '#/sandbox/viewModule.ts';

/*
 * Constants.
 */

const NO_PAGE_TEXT = {onLegend: () => undefined, onCaption: () => undefined, onReadout: () => undefined};

const THEME = signal<'light' | 'dark'>('light');

const MODULE = createViewModule({
  binding: undefined,
  scope: {effect, addDisposer: () => undefined},
  pageText: NO_PAGE_TEXT,
  visible: signal(true),
  theme: THEME,
  reducedMotion: signal(false),
  face: createCellFace(),
  selectChart: () => {
    throw new Error('No chart picks here.');
  },
  selectRows: () => {
    throw new Error('No table selects here.');
  }
});

/*
 * Tests.
 */

describe('createViewModule', () => {
  test('gives a cell with no view a `view` that says so when it is used', () => {
    const view = MODULE.view as HTMLElement;

    expect(() => view.append('x')).toThrow('`view` needs a view');
  });

  test.each(['theme', 'visible', 'reducedMotion'])('gives %s to read, never to set for every cell', name => {
    expect(MODULE[name]).not.toHaveProperty('set');
  });

  test('gives the page’s theme as it changes', () => {
    const theme = MODULE.theme as Signal<string>;

    THEME.set('dark');

    expect(theme.get()).toBe('dark');
  });
  test('retains named chart rows for queries and picks in the same source order', async () => {
    const face = createCellFace();
    const session = createControlSession('chart', []);
    const module = createViewModule({
      binding: undefined,
      scope: {effect, addDisposer: () => undefined},
      pageText: NO_PAGE_TEXT,
      visible: signal(true),
      theme: THEME,
      reducedMotion: signal(false),
      face,
      selectChart: (display, options, spec) =>
        createChartPick({
          placer: session.placer,
          bindingId: 'chart',
          spec,
          specJson: display.specJson,
          options,
          isCurrent: () => true
        }),
      selectRows: () => {
        throw new Error('Unexpected table selection.');
      }
    });
    const first = {__row: 'authored', value: 2};
    const second = {__row: 'authored', value: 1};
    const rows = [first, second];
    const chart = module.chart as (spec: unknown, options: unknown) => Signal<unknown>;
    const picked = chart(
      {
        $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
        data: {name: 'source'},
        datasets: {source: rows},
        mark: 'point'
      },
      {pick: 'point'}
    );
    session.endBody();
    session.finish({picked});
    expect(
      session.setControl(0, {
        bindingId: 'chart',
        pick: [{kind: 'point', point: {series: 0, index: 1}}]
      })
    ).toBe(true);
    expect(picked.get()).toMatchObject({row: second});
    second.value = 9;
    const data = face.readTable();
    expect(data).toBeDefined();
    if (data === undefined) {
      throw new Error('Chart backing was not retained.');
    }
    const page = queryTableData(data, {
      search: '',
      filters: [],
      sorting: [{column: 'value', isDescending: false}],
      pageIndex: 0,
      pageSize: 10,
      pointProjection: {tableId: data.tableId, controlId: 0, bindingId: 'chart'}
    });
    expect(page.rows).toEqual([
      ['authored', '1'],
      ['authored', '2']
    ]);
    expect(page.pagePoints).toEqual([
      {series: 0, index: 1},
      {series: 0, index: 0}
    ]);
    expect(face.read()).toMatchObject({
      kind: 'vega-lite',
      data: {
        rowCount: 2,
        pagePoints: [
          {series: 0, index: 0},
          {series: 0, index: 1}
        ]
      }
    });
  });

  test('uses the same accessor-backed source rows for the plot, table and point picks', () => {
    const face = createCellFace();
    const session = createControlSession('chart', []);
    const module = createViewModule({
      binding: undefined,
      scope: {effect, addDisposer: () => undefined},
      pageText: NO_PAGE_TEXT,
      visible: signal(true),
      theme: THEME,
      reducedMotion: signal(false),
      face,
      selectChart: (display, options, spec) =>
        createChartPick({
          placer: session.placer,
          bindingId: 'chart',
          spec,
          specJson: display.specJson,
          options,
          isCurrent: () => true
        }),
      selectRows: () => {
        throw new Error('Unexpected table selection.');
      }
    });
    const rowReads = {count: 0};
    const first = {
      get value() {
        rowReads.count += 1;
        return rowReads.count;
      },
      day: new Date('2025-01-01T00:00:00.000Z')
    };
    const next = {value: 2, day: new Date('2025-01-02T00:00:00.000Z')};
    const reads = {count: 0};
    const chart = module.chart as (spec: unknown, options: unknown) => Signal<unknown>;
    const picked = chart(
      {
        $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
        data: {
          get values() {
            reads.count += 1;
            if (reads.count === 1) {
              return [first];
            }
            return [next];
          }
        },
        mark: 'point'
      },
      {pick: 'point'}
    );
    session.endBody();
    session.finish({picked});
    expect(
      session.setControl(0, {
        bindingId: 'chart',
        pick: [{kind: 'point', point: {series: 0, index: 0}}]
      })
    ).toBe(true);
    const display = face.read();
    if (display?.kind !== 'vega-lite') {
      throw new Error('Chart was not retained.');
    }
    expect(JSON.parse(display.specJson).data.values).toEqual([{value: 1, day: '2025-01-01T00:00:00.000Z'}]);
    expect(display.data?.rows).toEqual([['1', '2025-01-01']]);
    const pickValue = picked.get();
    if (typeof pickValue !== 'object' || pickValue === null || !('row' in pickValue)) {
      throw new Error('Point pick did not return a row.');
    }
    expect(pickValue.row).toBe(first);
    expect(rowReads.count).toBe(1);
  });

  test.each([
    [{value: 7}, [['7']], undefined],
    [7, undefined, 'table takes an array of rows, each an object of column names to values.']
  ])('uses the row serialization for the chart data: %s', (serialized, expectedRows, expectedError) => {
    const face = createCellFace();
    const module = createUnselectedViewModule(face);
    class SourceRow {
      #value = serialized;
      toJSON() {
        return this.#value;
      }
    }
    const chart = module.chart as (spec: unknown) => void;
    chart({
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      data: {values: [new SourceRow()]},
      mark: 'point'
    });
    const display = face.read();
    if (display?.kind !== 'vega-lite') {
      throw new Error('Chart was not retained.');
    }
    expect(JSON.parse(display.specJson).data.values).toEqual([serialized]);
    expect(display.data?.rows).toEqual(expectedRows);
    expect(display.dataError).toBe(expectedError);
  });

  test('keeps a near-limit named dataset in its original placement without doubling it', () => {
    const face = createCellFace();
    const module = createUnselectedViewModule(face);
    const chart = module.chart as (spec: unknown) => void;
    const value = 'x'.repeat(3 * 1024 * 1024);
    chart({
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      data: {name: 'source'},
      datasets: {source: [{value}]},
      mark: 'point'
    });
    const display = face.read();
    if (display?.kind !== 'vega-lite') {
      throw new Error('Chart was not retained.');
    }
    const spec = JSON.parse(display.specJson);
    expect(spec.data).toEqual({name: 'source'});
    expect(spec.datasets.source[0].value).toBe(value);
    expect(display.specJson.length).toBeLessThan(4 * 1024 * 1024);
    expect(display.data?.rowCount).toBe(1);
  });

  test('keeps a chart drawable and reports the table column bound without partial backing', () => {
    const face = createCellFace();
    const module = createUnselectedViewModule(face);
    const row = Object.fromEntries(Array.from({length: 201}, (_, index) => [`column${index}`, index]));
    const chart = module.chart as (spec: unknown) => void;
    chart({
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      data: {values: [row]},
      mark: 'point'
    });
    const display = face.read();
    if (display?.kind !== 'vega-lite') {
      throw new Error('Chart was not retained.');
    }
    expect(JSON.parse(display.specJson).data.values).toEqual([row]);
    expect(display.dataError).toBe('A table shows at most 200 columns, and these rows have more.');
    expect(display.data).toBeUndefined();
    expect(face.readTable()).toBeUndefined();
  });

  test('leaves a URL chart drawable without table backing', () => {
    const face = createCellFace();
    const module = createUnselectedViewModule(face);
    const chart = module.chart as (spec: unknown) => void;
    chart({
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      data: {url: 'data.csv'},
      mark: 'point'
    });
    expect(face.read()).toMatchObject({kind: 'vega-lite'});
    expect(face.readTable()).toBeUndefined();
  });

  test('preserves native boxed scalar serialization rather than inventing object rows', () => {
    const face = createCellFace();
    const module = createUnselectedViewModule(face);
    const values: readonly unknown[] = [Object(7), Object('metals'), Object(false)];
    const rows = values.map(value => ({toJSON: () => value}));
    const chart = module.chart as (spec: unknown) => void;
    chart({
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      data: {values: rows},
      mark: 'point'
    });
    const display = face.read();
    if (display?.kind !== 'vega-lite') {
      throw new Error('Chart was not retained.');
    }
    expect(JSON.parse(display.specJson).data.values).toEqual([7, 'metals', false]);
    expect(display.data).toBeUndefined();
    expect(display.dataError).toBe('table takes an array of rows, each an object of column names to values.');
  });
});

/*
 * Helpers.
 */

function createUnselectedViewModule(face: CellFace) {
  return createViewModule({
    binding: undefined,
    scope: {effect, addDisposer: () => undefined},
    pageText: NO_PAGE_TEXT,
    visible: signal(true),
    theme: THEME,
    reducedMotion: signal(false),
    face,
    selectChart: () => {
      throw new Error('Unexpected pick.');
    },
    selectRows: () => {
      throw new Error('Unexpected table selection.');
    }
  });
}
