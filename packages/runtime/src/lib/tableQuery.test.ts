import {describe, expect, test} from 'vite-plus/test';

import {queryTableData} from '#/lib/tableQuery.ts';
import {computeRowId} from '#/lib/tableRowIds.ts';
import {MAX_CELL_TEXT_LENGTH, MAX_ROW_ID_LENGTH, MAX_ROW_IDS} from '#/schemas/tables.ts';
import type {TableData, TableQuery} from '#/schemas/tables.ts';

/*
 * Constants.
 */

const CITIES = makeCities([
  ['Oslo', 9],
  ['Miami', 30],
  ['Lima', undefined],
  ['Madrid', 30],
  ['Muscat', 38]
]);

/*
 * Tests.
 */

describe('queryTableData', () => {
  test('searches every column, sorts by value with ties broken by the next column, and pages', () => {
    const sorting = [
      {column: 'high', isDescending: true},
      {column: 'city', isDescending: false}
    ];

    expect(queryTableData(CITIES, ask({search: 'm', sorting, pageSize: 3}))).toEqual({
      rows: [
        ['Muscat', '38'],
        ['Madrid', '30'],
        ['Miami', '30']
      ],
      rowCount: 4,
      tableId: 0
    });
    expect(readCities(CITIES, {search: 'm', pageIndex: 1, pageSize: 3})).toEqual(['Muscat']);
  });

  test('keeps a missing value last whichever way its column sorts, and finds no text in it', () => {
    for (const isDescending of [false, true]) {
      expect(readCities(CITIES, {sorting: [{column: 'high', isDescending}]}).at(-1)).toBe('Lima');
    }
    expect(
      readCities(
        makeCities([
          [undefined, 1],
          ['undefined', 2]
        ]),
        {search: 'undefined'}
      )
    ).toEqual(['undefined']);
  });

  test('keeps the rows that pass every column filter, and never a missing value', () => {
    const filters = [
      {column: 'city', kind: 'text', contains: 'M'},
      {column: 'high', kind: 'range', max: 30}
    ] as const;

    expect(readCities(CITIES, {filters: [...filters]})).toEqual(['Miami', 'Madrid']);
    expect(readCities(CITIES, {filters: [{column: 'high', kind: 'range', min: 10}]})).toEqual([
      'Miami',
      'Madrid',
      'Muscat'
    ]);
  });

  test('sorts text ignoring case, by code point, keeping tied rows in their order', () => {
    const names = makeCities([
      ['b', 1],
      ['a2', 2],
      ['A', 3],
      ['a10', 4],
      ['a', 5],
      ['😀', 6],
      ['￯', 7]
    ]);

    expect(readCities(names, {sorting: [{column: 'city', isDescending: false}]})).toEqual([
      'A',
      'a',
      'a10',
      'a2',
      'b',
      '￯',
      '😀'
    ]);
  });

  test('gives every kept row’s identity in the query’s order when asked, by key or by every column', () => {
    const page = queryTableData(
      CITIES,
      ask({
        search: 'm',
        sorting: [{column: 'high', isDescending: true}],
        pageSize: 1,
        withRowIds: {key: 'city'}
      })
    );

    expect(page.rows).toEqual([['Muscat', '38']]);
    expect(page.rowIds).toEqual(['Muscat', 'Miami', 'Madrid', 'Lima']);
    expect(queryTableData(CITIES, ask({search: 'lima', withRowIds: {}})).rowIds).toEqual([
      JSON.stringify(['Lima', ''])
    ]);
  });

  test('names each row of a page by its whole text, which the page may show cut', () => {
    const long = 'x'.repeat(2 * MAX_CELL_TEXT_LENGTH);
    const data = makeCities([
      [`${long}a`, 1],
      [`${long}b`, 1]
    ]);

    const byRow = queryTableData(data, ask({withRowIds: {}}));
    const byKey = queryTableData(data, ask({withRowIds: {key: 'city'}}));

    expect(byRow.rows[0]).toEqual(byRow.rows[1]);
    expect(byRow.pageRowIds).toEqual(
      Array.from({length: data.rowCount}, (_, row) =>
        computeRowId(
          data.columns.map((_, column) => data.readCell(row, column)),
          undefined
        )
      )
    );
    expect(new Set(byRow.pageRowIds).size).toBe(2);
    expect(new Set(byKey.pageRowIds).size).toBe(2);
    expect(byKey.pageRowIds?.every(rowId => rowId.length <= MAX_ROW_ID_LENGTH)).toBe(true);
  });

  test('answers which rows of the page are picked, and how many picks the filter keeps and hides, when asked', () => {
    // Miami and Lima, by position.
    const picked = new Set([1, 2]);
    const query = ask({search: 'm', sorting: [{column: 'high', isDescending: true}], pageSize: 2});

    expect(queryTableData(CITIES, {...query, withPicks: true}, picked)).toMatchObject({
      rows: [
        ['Muscat', '38'],
        ['Miami', '30']
      ],
      pagePicked: [false, true],
      pickedCount: {kept: 2, total: 2}
    });
    expect(queryTableData(CITIES, ask({search: 'oslo', withPicks: true}), picked).pickedCount).toEqual({
      kept: 0,
      total: 2
    });
    expect(queryTableData(CITIES, query, picked)).not.toHaveProperty('pagePicked');
  });

  test('ties equal numbers, infinities too, so the next column decides', () => {
    const data = makeCities([
      ['b', Infinity],
      ['a', Infinity],
      ['c', -Infinity]
    ]);
    const sorting = [
      {column: 'high', isDescending: false},
      {column: 'city', isDescending: false}
    ];

    expect(readCities(data, {sorting})).toEqual(['c', 'a', 'b']);
  });

  test('cuts a long text on the page, and names no rows past the cap of identities', () => {
    const many = makeCities(Array.from({length: MAX_ROW_IDS + 1}, (_, index) => ['x'.repeat(2000), index]));

    const page = queryTableData(many, ask({pageSize: 1, withRowIds: {}}));

    expect(page.rows[0]?.[0]).toHaveLength(MAX_CELL_TEXT_LENGTH + 1);
    expect(page.rowIds).toBeUndefined();
  });
  test('restricts source points before filtering, sorting, paging and counting', () => {
    const page = queryTableData(
      CITIES,
      ask({
        search: 'm',
        sorting: [{column: 'high', isDescending: true}],
        pageSize: 1,
        pageIndex: 1,
        pointProjection: {
          tableId: CITIES.tableId,
          controlId: 0,
          bindingId: 'chart',
          only: [
            {series: 0, index: 1},
            {series: 0, index: 3},
            {series: 0, index: 4}
          ]
        },
        withPicks: true
      }),
      new Set([1, 4])
    );
    expect(page.rowCount).toBe(3);
    expect(page.rows[0]?.[0]).toBe('Miami');
    expect(page.pagePoints).toEqual([{series: 0, index: 1}]);
    expect(page.rowPoints).toEqual([
      {series: 0, index: 4},
      {series: 0, index: 1},
      {series: 0, index: 3}
    ]);
    expect(page.pagePicked).toEqual([true]);
    expect(page.pickedCount).toEqual({kept: 2, total: 2});
  });

  test('an empty point restriction yields an empty page and complete empty projection', () => {
    const page = queryTableData(
      CITIES,
      ask({
        pointProjection: {tableId: CITIES.tableId, controlId: 0, bindingId: 'chart', only: []}
      })
    );
    expect(page).toMatchObject({rowCount: 0, rows: [], pagePoints: [], rowPoints: []});
  });

  test('projects duplicate long cells by source position rather than displayed text', () => {
    const text = 'a'.repeat(MAX_CELL_TEXT_LENGTH + 10);
    const data = makeCities([
      [text, 1],
      [text, 1]
    ]);
    const page = queryTableData(
      data,
      ask({
        sorting: [{column: 'city', isDescending: false}],
        pointProjection: {tableId: data.tableId, controlId: 0, bindingId: 'chart'}
      })
    );
    expect(page.rows[0]).toEqual(page.rows[1]);
    expect(page.pagePoints).toEqual([
      {series: 0, index: 0},
      {series: 0, index: 1}
    ]);
    expect(page.rowPoints).toEqual(page.pagePoints);
  });

  test('projects more rows than the normal table identity cap', () => {
    const data = makeCities(Array.from({length: MAX_ROW_IDS + 1}, () => ['same', 1]));
    const page = queryTableData(
      data,
      ask({
        pointProjection: {tableId: data.tableId, controlId: 0, bindingId: 'chart'}
      })
    );
    expect(page.rowPoints).toHaveLength(MAX_ROW_IDS + 1);
    expect(page.rowPoints?.[MAX_ROW_IDS]).toEqual({series: 0, index: MAX_ROW_IDS});
  });

  test('omits an oversized complete projection without truncating backing rows', () => {
    const data = makeCities(Array.from({length: 200_000}, (_, index) => [`row ${index}`, index]));
    const page = queryTableData(
      data,
      ask({
        pageIndex: 19_999,
        pointProjection: {tableId: data.tableId, controlId: 0, bindingId: 'chart'}
      })
    );
    expect(page.rowCount).toBe(200_000);
    expect(page.rows[0]?.[0]).toBe('row 199990');
    expect(page.pagePoints?.[0]).toEqual({series: 0, index: 199990});
    expect(page.rowPoints).toBeUndefined();
  });
});

/*
 * Helpers.
 */

/** A table of a text column `city` and a number column `high`. */
function makeCities(rows: readonly (readonly [string | undefined, number | undefined])[]): TableData {
  return {
    tableId: 0,
    columns: [
      {name: 'city', align: 'start'},
      {name: 'high', align: 'end'}
    ],
    rowCount: rows.length,
    readCell: (row, column) => {
      const value = rows[row]?.[column];
      return value === undefined ? undefined : String(value);
    },
    readNumber: (row, column) => (column === 1 ? rows[row]?.[1] : undefined)
  };
}

function ask(query: Partial<TableQuery>): TableQuery {
  return {search: '', filters: [], sorting: [], pageIndex: 0, pageSize: 10, ...query};
}

function readCities(data: TableData, query: Partial<TableQuery>): readonly string[] {
  return queryTableData(data, ask(query)).rows.map(([city]) => city ?? '');
}
