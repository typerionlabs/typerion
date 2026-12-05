import {markCalendarDate} from '@typerionlabs/format/temporal';
import {describe, expect, test, vi} from 'vite-plus/test';

import {queryTableData} from '#/lib/tableQuery.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import {computeTableData, computeTableDisplay, readExportColumnNames} from '#/sandbox/tables.ts';
import {createTableSelections} from '#/sandbox/tableSelection.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {FIRST_PAGE_SIZE, MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';
import type {TableData} from '#/schemas/tables.ts';

/*
 * Tests.
 */

test('completion reads own column names across rows without invoking row or index getters', () => {
  const read = vi.fn();
  const row = Object.assign(Object.create({inherited: 1}), {mass: 1});
  Object.defineProperty(row, 'units', {enumerable: true, get: read});
  expect(readExportColumnNames([row, {period: 2}])).toEqual(['mass', 'units', 'period']);
  const indexed = Object.defineProperty([], 0, {get: read});
  expect(readExportColumnNames(indexed)).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
});

test('completion preserves declared columns of an empty table', () => {
  const rows = attachTableColumns([], [{name: 'mass', type: 'number', hasBlank: false}]);
  expect(readExportColumnNames(rows)).toEqual(['mass']);
});

test('completion stays within existing table column and name caps', () => {
  const wide = Object.fromEntries(
    Array.from({length: MAX_TABLE_COLUMNS + 1}, (_, index) => [`c${index}`, 1])
  );
  expect(readExportColumnNames([wide])).toBeUndefined();
  expect(readExportColumnNames([{['x'.repeat(MAX_TEXT_LENGTH + 1)]: 1}])).toBeUndefined();
});

describe('computeTableData', () => {
  test('makes a column of numbers a number column, and writes a day as its day', () => {
    const {data} = computeTableData([
      {day: markCalendarDate(new Date('1781-03-13')), moons: 27, note: undefined},
      {day: new Date('2026-11-06T12:00:00Z'), moons: 2n, note: {kind: 'ice'}}
    ]);

    expect(data.columns).toEqual([
      {name: 'day', align: 'start'},
      {name: 'moons', align: 'end'},
      {name: 'note', align: 'start'}
    ]);
    expect(readRows(data)).toEqual([
      ['1781-03-13', '27', undefined],
      ['2026-11-06T12:00:00.000Z', '2', '{"kind":"ice"}']
    ]);
    expect(data.readNumber(0, 1)).toBe(27);
    expect(data.readNumber(1, 1)).toBe(2);
    expect(data.readNumber(0, 0)).toBeUndefined();
  });

  test('reads only a row’s own values, never ones it inherits', () => {
    const {data} = computeTableData([{toString: 'own'}, JSON.parse('{"__proto__": 1, "constructor": 2}')]);

    expect(readRows(data)).toEqual([
      ['own', undefined, undefined],
      [undefined, '1', '2']
    ]);
  });

  test('refuses rows that aren’t objects, or more columns than a table shows, in the author’s words', () => {
    const reads = {count: 0};
    const wide = Object.defineProperties(
      {},
      Object.fromEntries(
        Array.from({length: MAX_TABLE_COLUMNS + 1}, (_, index) => [
          `c${index}`,
          {
            enumerable: true,
            get: () => {
              reads.count += 1;
              throw new Error('Do not read cells before the column cap.');
            }
          }
        ])
      )
    );

    expect(() => computeTableData([1, 2])).toThrow('table takes an array of rows');
    expect(() => computeTableData([wide])).toThrow(`A table shows at most ${MAX_TABLE_COLUMNS} columns`);
    expect(reads.count).toBe(0);
  });

  test('normalizes mutable cells once and reuses one backing for pages, sorting, filtering and descriptor picks', () => {
    const count = {formatted: 0};
    const payload = {
      toJSON: () => {
        count.formatted += 1;
        return {value: 'large'};
      }
    };
    const rows = Array.from({length: 100_023}, (_, id) => ({id, payload}));
    const {data} = computeTableData(rows);
    expect(count.formatted).toBe(rows.length);
    const query = {search: '', filters: [], sorting: [], pageIndex: 1000, pageSize: 100};
    const last = queryTableData(data, query);
    expect(last.rows).toHaveLength(23);
    expect(last.rows[22]?.[0]).toBe('100022');
    expect(count.formatted).toBe(rows.length);
    const selections = createTableSelections(() => undefined);
    selections.bind('large', data, rows, {mode: 'many', key: 'id'});
    expect(count.formatted).toBe(rows.length);
    selections.setMatch(
      'large',
      {
        search: '',
        filters: [{kind: 'range', column: 'id', min: 100_020}],
        includeRowIds: ['0', '100022'],
        exceptRowIds: ['0', '100022']
      },
      1
    );
    expect(count.formatted).toBe(rows.length);
    const filtered = queryTableData(
      data,
      {
        ...query,
        pageIndex: 0,
        pageSize: 1,
        filters: [{kind: 'range', column: 'id', min: 100_020}],
        sorting: [{column: 'id', isDescending: true}],
        withPicks: true
      },
      selections.readPicked('large')
    );
    expect(filtered).toMatchObject({
      rows: [['100022', '{"value":"large"}']],
      rowCount: 3,
      pagePicked: [false],
      pickedCount: {kept: 2, total: 2}
    });
    expect(count.formatted).toBe(rows.length);
  });

  test('keeps a revision stable after caller order, values, dates and nested objects change', () => {
    const first = {id: 1, when: markCalendarDate(new Date('2024-01-01')), nested: {value: 'before'}};
    const second = {id: 2, when: markCalendarDate(new Date('2024-02-01')), nested: {value: 'second'}};
    const source = [first, second];
    const {data, rows} = computeTableData(source);
    // These author mutations must not change an existing revision's display or query backing.
    source.reverse();
    source.push({id: 3, when: markCalendarDate(new Date('2024-03-01')), nested: {value: 'third'}});
    first.id = 9;
    first.when.setUTCFullYear(2030);
    first.nested.value = 'after';
    expect(readRows(data)).toEqual([
      ['1', '2024-01-01', '{"value":"before"}'],
      ['2', '2024-02-01', '{"value":"second"}']
    ]);
    expect(rows[0]).toBe(first);
    expect(rows[1]).toBe(second);
    const page = queryTableData(data, {
      search: 'before',
      filters: [{kind: 'range', column: 'id', max: 2}],
      sorting: [{column: 'id', isDescending: true}],
      pageIndex: 0,
      pageSize: 10
    });
    expect(page.rows).toEqual([['1', '2024-01-01', '{"value":"before"}']]);
    expect(
      queryTableData(data, {
        search: '',
        filters: [],
        sorting: [{column: 'id', isDescending: true}],
        pageIndex: 0,
        pageSize: 1
      }).rows
    ).toEqual([['2', '2024-02-01', '{"value":"second"}']]);
    expect(computeTableData(source).data.rowCount).toBe(3);
    expect(readRows(computeTableData(source).data)[1]).toEqual(['9', '2030-01-01', '{"value":"after"}']);
    const selections = createTableSelections(() => undefined);
    const selected = selections.bind('stable', data, rows, {mode: 'many', key: 'id'});
    selections.setMatch('stable', {search: 'before', filters: [], exceptRowIds: []}, 1);
    expect((selected.value.get() as unknown[])[0]).toBe(first);
  });

  test('captures own getters once and retains formatting for values that cannot be cloned or serialized', () => {
    const reads = {count: 0};
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const {data} = computeTableData([
      {
        get count() {
          reads.count += 1;
          return reads.count;
        },
        invalid: new Date(NaN),
        circular,
        fn: () => 1,
        symbol: Symbol('cell'),
        custom: {toJSON: () => ({value: 1})}
      }
    ]);
    expect(reads.count).toBe(1);
    expect(readRows(data)).toEqual([['1', 'Invalid Date', undefined, undefined, undefined, '{"value":1}']]);
    expect(readRows(data)[0]?.[0]).toBe('1');
    expect(data.readNumber(0, 0)).toBe(1);
    expect(reads.count).toBe(1);
  });

  test('every many-pick inherits source schema without copying rows or changing single picks', () => {
    const columns = [
      {name: 'id', type: 'number', hasBlank: false},
      {name: 'nullable', type: 'number', hasBlank: true}
    ] as const;
    const source = attachTableColumns(
      [
        {id: 1, nullable: null},
        {id: 2, nullable: 4}
      ],
      columns
    );
    const {data, rows} = computeTableData(source);
    const selections = createTableSelections(() => undefined);
    const many = selections.bind('many', data, rows, {mode: 'many', key: 'id'});
    expect(readTableColumns(many.value.get() as unknown[])).toEqual(columns);
    selections.set('many', ['1'], 1);
    const picked = many.value.get() as unknown[];
    expect(picked[0]).toBe(source[0]);
    expect(readTableColumns(picked)).toEqual(columns);
    expect(Object.keys(picked)).toEqual(['0']);
    const one = selections.bind('one', data, rows, {mode: 'one', key: 'id'});
    expect(one.value.get()).toBeUndefined();
    selections.set('one', ['1'], 1);
    expect(one.value.get()).toBe(source[0]);
    expect(Object.keys(source)).toEqual(['0', '1']);
  });
});

describe('computeTableDisplay', () => {
  test('carries the first page and the whole count, and how the table selects', () => {
    const {data} = computeTableData(Array.from({length: FIRST_PAGE_SIZE + 5}, (_, index) => ({index})));

    const display = computeTableDisplay(data, {mode: 'one'});

    expect([display.rows.length, display.rowCount, display.selection]).toEqual([
      FIRST_PAGE_SIZE,
      15,
      {mode: 'one'}
    ]);
  });
});

function readRows(data: TableData): readonly (readonly (string | undefined)[])[] {
  return Array.from({length: data.rowCount}, (_, row) =>
    data.columns.map((_, column) => data.readCell(row, column))
  );
}
