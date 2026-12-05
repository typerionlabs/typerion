import {computeTextSha256} from '@typerionlabs/format/hash';
import {describe, expect, test} from 'vite-plus/test';

import {computeRecordedTableJson, readRecordedTable} from '#/lib/recordedTable.ts';
import {queryTableData} from '#/lib/tableQuery.ts';
import {computeTableData} from '#/sandbox/tables.ts';
import {RECORDED_TABLE_ID} from '#/schemas/displays.ts';
import {MAX_CELL_TEXT_LENGTH, MAX_RECORDED_TABLE_LENGTH} from '#/schemas/tables.ts';
import type {TableData, TableQuery} from '#/schemas/tables.ts';

/*
 * Constants.
 */

const LONG_NOTE = `Oslo ${'fjord '.repeat(MAX_CELL_TEXT_LENGTH)}`;

const CITIES = computeTableData([
  {city: 'Oslo', people: 709_000, note: LONG_NOTE},
  {city: 'Lima', people: 10_000_000n, note: 'coast'},
  {city: 'Malmö', people: Number.POSITIVE_INFINITY, note: undefined},
  {city: 'Mumbai 😀', people: undefined, note: {kind: 'monsoon'}},
  {city: 'Manaus', people: Number.NaN, note: 'river'},
  {city: 'Madrid', people: -0, note: ''}
]).data;

const QUERY: TableQuery = {
  search: 'm',
  filters: [{column: 'people', kind: 'range', min: -1}],
  sorting: [{column: 'people', isDescending: true}],
  pageIndex: 0,
  pageSize: 3
};

/*
 * Tests.
 */

describe('recorded whole tables', () => {
  test('reads pre-cutover JSON null blanks with the same display and filtering semantics', async () => {
    const json = JSON.stringify({
      rowCount: 2,
      columns: [{name: 'value', align: 'end', texts: [null, '3'], numbers: [null, 3]}]
    });
    const recorded = await readRecordedTable(await computeTextSha256(json), json);
    expect(recorded.readCell(0, 0)).toBeUndefined();
    expect(recorded.readNumber(0, 0)).toBeUndefined();
    expect(
      queryTableData(recorded, {...QUERY, search: '', filters: [], sorting: [], pageSize: 10}).rows
    ).toEqual([[''], ['3']]);
  });

  test.each<[string, TableQuery]>([
    ['a plain page', {...QUERY, search: '', filters: [], sorting: [], pageSize: 10}],
    ['a search, a range filter and a sort', QUERY],
    [
      'a later page sorted by text with row identities',
      {
        ...QUERY,
        filters: [],
        sorting: [{column: 'note', isDescending: false}],
        pageIndex: 1,
        pageSize: 2,
        withRowIds: {key: 'city'}
      }
    ],
    [
      'a text filter on a long text',
      {...QUERY, search: '', filters: [{column: 'note', kind: 'text', contains: 'fjord'}]}
    ]
  ])('answer %s as the live table does', async (_name, query) => {
    const json = computeRecordedTableJson(CITIES);
    if (json === undefined) {
      throw new Error('The table should fit a record.');
    }
    const recorded = await readRecordedTable(await computeTextSha256(json), json);

    expect(queryTableData(recorded, query)).toEqual({
      ...queryTableData(CITIES, query),
      tableId: RECORDED_TABLE_ID
    });
  });

  test('keeps each cell’s whole text and every number JSON cannot carry', async () => {
    const json = computeRecordedTableJson(CITIES) ?? '';
    const recorded = await readRecordedTable(await computeTextSha256(json), json);

    expect(recorded.readCell(0, 2)).toBe(LONG_NOTE);
    expect(recorded.readCell(2, 2)).toBeUndefined();
    expect(recorded.readCell(5, 2)).toBe('');
    expect([2, 3, 4].map(row => recorded.readNumber(row, 1))).toEqual([Infinity, undefined, undefined]);
    expect(recorded.readNumber(0, 0)).toBeUndefined();
  });

  test('records no table longer than a record keeps, and stops reading it once past', () => {
    const reads = {count: 0};
    const huge: TableData = {
      tableId: 0,
      columns: [{name: 'text', align: 'start'}],
      rowCount: MAX_RECORDED_TABLE_LENGTH,
      readCell: () => {
        reads.count += 1;
        return 'x'.repeat(100);
      },
      readNumber: () => undefined
    };

    expect(computeRecordedTableJson(huge)).toBeUndefined();
    expect(reads.count).toBeLessThan(MAX_RECORDED_TABLE_LENGTH / 100);
  });

  test('refuses a file that isn’t the one its hash names', async () => {
    const json = computeRecordedTableJson(CITIES) ?? '';

    await expect(readRecordedTable('0'.repeat(64), json)).rejects.toThrow(/SHA-256 mismatch/);
  });

  test('refuses a column without one cell per row', async () => {
    const json = JSON.stringify({rowCount: 2, columns: [{name: 'city', align: 'start', texts: ['Oslo']}]});

    await expect(readRecordedTable(await computeTextSha256(json), json)).rejects.toThrow(/one cell per row/);
  });
});
