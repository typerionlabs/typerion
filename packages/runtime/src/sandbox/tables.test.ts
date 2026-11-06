import {describe, expect, test} from 'vite-plus/test';

import {computeTableData, computeTableDisplay} from '#/sandbox/tables.ts';
import {FIRST_PAGE_SIZE, MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';

/*
 * Tests.
 */

describe('computeTableData', () => {
  test('makes a column of numbers a number column, and writes a day as its day', () => {
    const {data} = computeTableData([
      {day: new Date('1781-03-13'), moons: 27, note: undefined},
      {day: new Date('2026-11-06T12:00:00Z'), moons: 2n, note: {kind: 'ice'}}
    ]);

    expect(data).toEqual({
      columns: [
        {name: 'day', align: 'start'},
        {name: 'moons', align: 'end'},
        {name: 'note', align: 'start'}
      ],
      rows: [
        ['1781-03-13', '27', undefined],
        ['2026-11-06T12:00:00.000Z', '2', '{"kind":"ice"}']
      ],
      numbers: [undefined, [27, 2], undefined],
      tableId: expect.any(Number)
    });
  });

  test('reads only a row’s own values, never ones it inherits', () => {
    const {data} = computeTableData([{toString: 'own'}, JSON.parse('{"__proto__": 1, "constructor": 2}')]);

    expect(data.rows).toEqual([
      ['own', undefined, undefined],
      [undefined, '1', '2']
    ]);
  });

  test('refuses rows that aren’t objects, or more columns than a table shows, in the author’s words', () => {
    const wide = Object.fromEntries(
      Array.from({length: MAX_TABLE_COLUMNS + 1}, (_, index) => [`c${index}`, index])
    );

    expect(() => computeTableData([1, 2])).toThrow('table takes an array of rows');
    expect(() => computeTableData([wide])).toThrow(`A table shows at most ${MAX_TABLE_COLUMNS} columns`);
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
