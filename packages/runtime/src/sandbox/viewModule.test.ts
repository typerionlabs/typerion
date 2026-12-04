import {markCalendarDate} from '@typerionlabs/format/temporal';
import {describe, expect, test} from 'vite-plus/test';

import {queryTableData} from '#/lib/tableQuery.ts';
import {createCellFace} from '#/sandbox/cellFace.ts';
import type {CellFace} from '#/sandbox/cellFace.ts';
import {createChartPick} from '#/sandbox/chartSelection.ts';
import type {ControlPlacer} from '#/sandbox/controls.ts';
import {createControlSession} from '#/sandbox/controlSession.ts';
import {createBarFigure, createDotFigure} from '#/sandbox/plotFigure.fixture.ts';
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
  test('preserves calendar identity through real chart snapshots without reclassifying midnight timestamps', () => {
    const face = createCellFace();
    const module = createUnselectedViewModule(face);
    const day = markCalendarDate(new Date('2026-11-03'));
    const instant = new Date('2026-11-03');
    (module.chart as (spec: unknown) => void)({mark: 'point', data: {values: [{day, instant}]}});
    day.setUTCDate(4);
    instant.setUTCDate(4);
    const display = face.read();
    if (display?.kind !== 'vega-lite') {
      throw new Error('Expected a retained chart.');
    }
    expect(JSON.parse(display.specJson).data.values).toEqual([
      {day: '2026-11-03', instant: '2026-11-03T00:00:00.000Z'}
    ]);
    expect(display.data?.rows).toEqual([['2026-11-03', '2026-11-03T00:00:00.000Z']]);
  });

  test('gives a cell with no view a `view` that says so when it is used', () => {
    const view = MODULE.view as HTMLElement;

    expect(() => view.append('x')).toThrow(Error);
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
      selectChart: (_figureText, options, source) =>
        createChartPick({
          placer: session.placer,
          bindingId: 'chart',
          source,
          options,
          readIsCurrent: () => true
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
    second.value = 9;
    session.endBody();
    session.finish({picked});
    expect(
      session.setControl(0, {
        bindingId: 'chart',
        pick: [{kind: 'point', point: {series: 0, index: 1}}]
      })
    ).toBe(true);
    expect(picked.get()).toMatchObject({row: second});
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
      selectChart: (_figureText, options, source) =>
        createChartPick({
          placer: session.placer,
          bindingId: 'chart',
          source,
          options,
          readIsCurrent: () => true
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
      day: markCalendarDate(new Date('2025-01-01T00:00:00.000Z'))
    };
    const next = {value: 2, day: markCalendarDate(new Date('2025-01-02T00:00:00.000Z'))};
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
    expect(JSON.parse(display.specJson).data.values).toEqual([{value: 1, day: '2025-01-01'}]);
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

  test("shows a Plot figure as its SVG with its marks, and its marks' rows as its data", () => {
    const face = createCellFace();
    const module = createUnselectedViewModule(face);
    const chart = module.chart as (figure: unknown) => void;

    chart(createDotFigure([{high: 2, rain: 1}]));

    const display = face.read();
    if (display?.kind !== 'svg') {
      throw new Error('The Plot figure was not shown as SVG.');
    }
    expect(display.marks?.map(({lines}) => lines)).toEqual([['High: 2', 'Rain: 1']]);
    expect(display.data?.rows).toEqual([['2', '1']]);
    expect(display.pick).toBeUndefined();
  });

  test("picks a Plot figure's marks as the rows they say, which another cell reads", () => {
    const face = createCellFace();
    const session = createControlSession('kinds', []);
    const module = createPickingViewModule(face, session.placer, 'kinds');
    const chart = module.chart as (figure: unknown, options: unknown) => Signal<unknown>;
    const figure = createBarFigure([
      {kind: 'clear', days: 25},
      {kind: 'wet', days: 165}
    ]);

    const picked = chart(figure, {pick: 'points', label: 'Kinds'});
    session.endBody();
    session.finish({picked});
    session.setControl(0, {bindingId: 'kinds', pick: [{kind: 'points', points: [{series: 0, index: 1}]}]});

    expect(picked.get()).toMatchObject({rows: [{Kind: 'wet', Days: 165}]});
    expect(face.read()).toMatchObject({kind: 'svg', pick: {bindingId: 'kinds', channels: ['points']}});
  });

  test("picks along a Plot figure's axes with a map of where they lie in its SVG", () => {
    const face = createCellFace();
    const session = createControlSession('dots', []);
    const module = createPickingViewModule(face, session.placer, 'dots');
    const chart = module.chart as (figure: unknown, options: unknown) => Signal<unknown>;

    chart(createDotFigure([{high: 2, rain: 1}]), {pick: 'xy'});

    expect(face.read()).toMatchObject({
      kind: 'svg',
      pick: {channels: ['x', 'y'], axes: [{title: 'High'}, {title: 'Rain'}]},
      pickMap: {box: {left: 40, top: 20, width: 580, height: 350}}
    });
  });

  test.each(['point', 'color'])("refuses pick '%s' on a Plot figure, naming the picks it takes", pick => {
    const module = createUnselectedViewModule(createCellFace());
    const chart = module.chart as (figure: unknown, options: unknown) => void;

    expect(() => chart(createDotFigure([{high: 2, rain: 1}]), {pick})).toThrow(
      "An Observable Plot figure picks along its axes, pick: 'x', 'y' or 'xy', or its marks, pick: 'points'."
    );
  });

  test('never defaults a DOM node whose own properties resemble a spec', () => {
    const face = createCellFace();
    const module = createUnselectedViewModule(face);
    const chart = module.chart as (spec: unknown) => void;
    const node = Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'svg'), {
      mark: 'bar',
      data: {values: [{value: 1}]}
    });
    expect(() => chart(node)).toThrow('chart takes a Vega-Lite spec, with its $schema.');
    expect(face.read()).toBeUndefined();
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

/** A view module whose charts bind their picks through `placer`, as `bindingId`. */
function createPickingViewModule(face: CellFace, placer: ControlPlacer, bindingId: string) {
  return createViewModule({
    binding: undefined,
    scope: {effect, addDisposer: () => undefined},
    pageText: NO_PAGE_TEXT,
    visible: signal(true),
    theme: THEME,
    reducedMotion: signal(false),
    face,
    selectChart: (_figureText, options, source) =>
      createChartPick({placer, bindingId, source, options, readIsCurrent: () => true}),
    selectRows: () => {
      throw new Error('Unexpected table selection.');
    }
  });
}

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
