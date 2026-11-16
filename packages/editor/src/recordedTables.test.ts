import {computeTextSha256} from '@typerionlabs/format/hash';
import {RECORDED_TABLE_ID} from '@typerionlabs/runtime';
import type {DisplayValue, TableQuery} from '@typerionlabs/runtime';
import type {RecordedCellSnapshot, RecordedViewSnapshot} from '@typerionlabs/runtime/recording';
import {expect, test, vi} from 'vitest';

import {createRecordedTableQuery} from '#/recordedTables.ts';

/*
 * Constants.
 */

const WHOLE = JSON.stringify({
  rowCount: 3,
  columns: [
    {name: 'star', align: 'start', texts: ['Vega', 'Deneb', 'Altair']},
    {name: 'distance', align: 'end', texts: ['25', '2600', '17'], numbers: [25, 2600, 17]}
  ]
});

const QUERY: TableQuery = {
  search: 'e',
  filters: [{column: 'distance', kind: 'range', max: 1000}],
  sorting: [{column: 'distance', isDescending: false}],
  pageIndex: 0,
  pageSize: 10
};

const LIVE_PAGE = {rows: [['live']], rowCount: 1, tableId: 4};

const COLUMNS = [
  {name: 'star', align: 'start'},
  {name: 'distance', align: 'end'}
] as const;

const RECORDED_DISPLAY: DisplayValue = {
  kind: 'table',
  columns: [...COLUMNS],
  rows: [['Vega', '25']],
  rowCount: 3,
  tableId: RECORDED_TABLE_ID
};

/*
 * Tests.
 */

test('a recorded table answers from its record, reading its file once, without the runtime', async () => {
  const hash = await computeTextSha256(WHOLE);
  const readRecordedTable = vi.fn(async () => WHOLE);
  const queryRuntime = vi.fn(async () => LIVE_PAGE);
  const query = createRecordedTableQuery({
    record: recordOf(hash),
    readRecordedTable,
    readDisplay: () => RECORDED_DISPLAY,
    queryRuntime
  });

  expect(await query('stars', QUERY)).toEqual({
    rows: [['Vega', '25']],
    rowCount: 1,
    tableId: RECORDED_TABLE_ID
  });
  expect(await query('stars', {...QUERY, search: '', filters: []})).toMatchObject({rowCount: 3});
  expect(readRecordedTable).toHaveBeenCalledTimes(1);
  expect(queryRuntime).not.toHaveBeenCalled();
});

test('a cell whose live result replaced its recorded table asks the runtime', async () => {
  const readRecordedTable = vi.fn(async () => WHOLE);
  const queryRuntime = vi.fn(async () => LIVE_PAGE);
  const query = createRecordedTableQuery({
    record: recordOf(await computeTextSha256(WHOLE)),
    readRecordedTable,
    readDisplay: () => ({...RECORDED_DISPLAY, tableId: 4}),
    queryRuntime
  });

  expect(await query('stars', QUERY)).toBe(LIVE_PAGE);
  expect(readRecordedTable).not.toHaveBeenCalled();
});

test('a query for picks asks the runtime, which holds them', async () => {
  const queryRuntime = vi.fn(async () => LIVE_PAGE);
  const query = createRecordedTableQuery({
    record: recordOf(await computeTextSha256(WHOLE)),
    readRecordedTable: async () => WHOLE,
    readDisplay: () => RECORDED_DISPLAY,
    queryRuntime
  });

  expect(await query('stars', {...QUERY, withPicks: true})).toBe(LIVE_PAGE);
});

test('a file that isn’t the one its hash names falls through to the runtime, and says why once', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const queryRuntime = vi.fn(async () => LIVE_PAGE);
  const query = createRecordedTableQuery({
    record: recordOf('0'.repeat(64)),
    readRecordedTable: async () => WHOLE,
    readDisplay: () => RECORDED_DISPLAY,
    queryRuntime
  });

  expect(await query('stars', QUERY)).toBe(LIVE_PAGE);
  expect(await query('stars', QUERY)).toBe(LIVE_PAGE);
  expect(logged).toHaveBeenCalledTimes(1);
  logged.mockRestore();
});

/*
 * Helpers.
 */

function recordOf(whole: string): RecordedViewSnapshot {
  const stars: RecordedCellSnapshot = {
    status: 'finished',
    logs: [],
    omittedLogs: 0,
    exports: [],
    controls: [],
    display: {
      kind: 'table',
      columns: [...COLUMNS],
      rows: [['Vega', '25']],
      rowCount: 3,
      whole
    }
  };
  return {version: 2, notebookHash: '', frameCssHash: '', cells: new Map([['stars', stars]]), omitted: []};
}
