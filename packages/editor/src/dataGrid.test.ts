import {readDataTable, readTableFile} from '@typerionlabs/format/data';
import {describe, expect, it} from 'vitest';

import {
  applySourceEdits,
  clearRange,
  copyRange,
  deleteColumn,
  deleteRows,
  dropColumnSettings,
  appendRecords,
  checkIsBlankRow,
  computeAdvance,
  findFieldAt,
  findMatches,
  HEADER_ROW,
  insertColumn,
  insertRow,
  insertRows,
  listSelectedCells,
  moveFocus,
  normalizeCheckboxBlock,
  pasteBlock,
  readMove,
  readRecords,
  keepColumnSettings,
  recordHistory,
  redoHistory,
  renameColumnSettings,
  setCell,
  setColumnKey,
  setColumnSet,
  setColumnType,
  undoHistory
} from '#/dataGrid.ts';

/*
 * Constants.
 */

const RECORDS = [
  ['name', 'kelvin'],
  ['Betelgeuse', '3600'],
  ['Rigel', '12100']
];
const LARGE_PASTE_ROWS = 200_000;

/*
 * Tests.
 */

describe('moving the focus', () => {
  it('stays inside the grid, the header included, and Tab wraps to the next row', () => {
    expect(moveFocus({row: 0, column: 0}, 'up', 2, 2, 10)).toEqual({row: HEADER_ROW, column: 0});
    expect(moveFocus({row: HEADER_ROW, column: 0}, 'up', 2, 2, 10)).toEqual({row: HEADER_ROW, column: 0});
    expect(moveFocus({row: 0, column: 1}, 'next', 2, 2, 10)).toEqual({row: 1, column: 0});
    expect(moveFocus({row: 1, column: 0}, 'previous', 2, 2, 10)).toEqual({row: 0, column: 1});
    expect(moveFocus({row: 0, column: 0}, 'page-down', 2000, 2, 10)).toEqual({row: 10, column: 0});
    expect(moveFocus({row: 5, column: 0}, 'grid-end', 2000, 2, 10)).toEqual({row: 1999, column: 1});
  });

  it('grows the table past the last row on Enter and on Tab from the last cell', () => {
    expect(computeAdvance({row: 1, column: 1}, 'down', 2, 2)).toEqual({
      kind: 'grow',
      position: {row: 2, column: 1}
    });
    expect(computeAdvance({row: 1, column: 1}, 'next', 2, 2)).toEqual({
      kind: 'grow',
      position: {row: 2, column: 0}
    });
    expect(computeAdvance({row: 1, column: 0}, 'next', 2, 2)).toEqual({
      kind: 'move',
      position: {row: 1, column: 1}
    });
    expect(computeAdvance({row: 0, column: 1}, 'down', 2, 2)).toEqual({
      kind: 'move',
      position: {row: 1, column: 1}
    });
    expect(computeAdvance({row: HEADER_ROW, column: 0}, 'down', 0, 2)).toEqual({
      kind: 'grow',
      position: {row: 0, column: 0}
    });
  });

  it('knows a row that holds no value', () => {
    expect(
      checkIsBlankRow(
        [
          ['name', 'kelvin'],
          ['', ''],
          ['Rigel', '']
        ],
        0
      )
    ).toBe(true);
    expect(
      checkIsBlankRow(
        [
          ['name', 'kelvin'],
          ['', ''],
          ['Rigel', '']
        ],
        1
      )
    ).toBe(false);
    expect(checkIsBlankRow(RECORDS, 2)).toBe(false);
    expect(checkIsBlankRow(RECORDS, HEADER_ROW)).toBe(false);
  });

  it('reads keys as moves', () => {
    expect(readMove({key: 'ArrowDown', ctrlKey: false, metaKey: false, shiftKey: false})).toBe('down');
    expect(readMove({key: 'Tab', ctrlKey: false, metaKey: false, shiftKey: true})).toBe('previous');
    expect(readMove({key: 'Home', ctrlKey: true, metaKey: false, shiftKey: false})).toBe('grid-start');
    expect(readMove({key: 'End', ctrlKey: false, metaKey: true, shiftKey: false})).toBe('grid-end');
    expect(readMove({key: 'a', ctrlKey: false, metaKey: false, shiftKey: false})).toBeUndefined();
  });
});

describe('editing the table', () => {
  it('writes values bound for a checkbox column as true or false, and leaves the others', () => {
    expect(
      normalizeCheckboxBlock(
        [
          ['yes', 'Y'],
          ['✗', '0']
        ],
        2,
        new Set([3])
      )
    ).toEqual([
      ['yes', 'true'],
      ['✗', 'false']
    ]);
  });

  it('sets, clears, inserts and deletes by data index', () => {
    expect(setCell(RECORDS, 1, 1, '12000')[2]).toEqual(['Rigel', '12000']);
    expect(setCell(RECORDS, HEADER_ROW, 1, 'k')[0]).toEqual(['name', 'k']);
    expect(clearRange(RECORDS, {anchor: {row: HEADER_ROW, column: 1}, focus: {row: 1, column: 1}})).toEqual([
      ['name', 'kelvin'],
      ['Betelgeuse', ''],
      ['Rigel', '']
    ]);
    expect(insertRow(RECORDS, 1)[2]).toEqual(['', '']);
    expect(insertRows(RECORDS, 0, [['Vega'], ['Sirius', '9940']])).toEqual([
      RECORDS[0],
      ['Vega', ''],
      ['Sirius', '9940'],
      ...RECORDS.slice(1)
    ]);
    expect(deleteRows(RECORDS, 0, 0)).toEqual([RECORDS[0], RECORDS[2]]);
    expect(insertColumn(RECORDS, 1).map(record => record[1])).toEqual(['column2', '', '']);
    expect(deleteColumn(RECORDS, 0)).toEqual([['kelvin'], ['3600'], ['12100']]);
  });

  it('deletes the final column as an empty table rather than zero-width CSV records', () => {
    expect(deleteColumn([['only'], ['first'], ['last']], 0)).toEqual([]);
  });

  it('refuses an entire row insertion when a later pasted row is wider than the table', () => {
    expect(insertRows(RECORDS, 0, [['Vega'], ['Sirius', '9940', 'extra']])).toEqual({
      problem: {row: 2, actual: 3, expected: 2}
    });
  });

  it('review.large.paste: writes every narrow block row in order without changing neighboring rows or fields', () => {
    const block = Array.from({length: LARGE_PASTE_ROWS}, (_, index) => [`pasted-${index}`]);
    const records = [
      ['name', 'preserved'],
      ['prefix', 'keep-prefix'],
      ...Array.from({length: LARGE_PASTE_ROWS}, (_, index) => [`old-${index}`, `keep-${index}`]),
      ['suffix', 'keep-suffix']
    ];

    expect(pasteBlock(records, {row: 1, column: 0}, block)).toEqual([
      ['name', 'preserved'],
      ['prefix', 'keep-prefix'],
      ...Array.from({length: LARGE_PASTE_ROWS}, (_, index) => [`pasted-${index}`, `keep-${index}`]),
      ['suffix', 'keep-suffix']
    ]);
  });

  it('review.large.paste: inserts every narrow row in order between untouched prefix and suffix rows', () => {
    const rows = Array.from({length: LARGE_PASTE_ROWS}, (_, index) => [`inserted-${index}`]);
    const records = [
      ['name', 'preserved'],
      ['prefix', 'keep-prefix'],
      ['suffix', 'keep-suffix']
    ];

    expect(insertRows(records, 1, rows)).toEqual([
      ['name', 'preserved'],
      ['prefix', 'keep-prefix'],
      ...Array.from({length: LARGE_PASTE_ROWS}, (_, index) => [`inserted-${index}`, '']),
      ['suffix', 'keep-suffix']
    ]);
  });

  it('pastes a block that grows the table with rows and named columns', () => {
    const pasted = pasteBlock(RECORDS, {row: 1, column: 1}, [
      ['1', 'a'],
      ['2', 'b']
    ]);
    expect(pasted).toEqual([
      ['name', 'kelvin', 'column3'],
      ['Betelgeuse', '3600', ''],
      ['Rigel', '1', 'a'],
      ['', '2', 'b']
    ]);
  });

  it('reserves each generated header before choosing the next pasted column name', () => {
    expect(pasteBlock([['column2'], ['x']], {row: 0, column: 1}, [['a', 'b', 'c']])).toEqual([
      ['column2', 'column3', 'column4', 'column5'],
      ['x', 'a', 'b', 'c']
    ]);
  });

  it('lists a selection as values for the status line and as rows for the clipboard', () => {
    const selection = {anchor: {row: HEADER_ROW, column: 1}, focus: {row: 1, column: 1}};
    expect(listSelectedCells(RECORDS, selection)).toEqual([
      {value: '3600', column: 1},
      {value: '12100', column: 1}
    ]);
    expect(copyRange(RECORDS, selection)).toEqual([['kelvin'], ['3600'], ['12100']]);
  });

  it('finds every cell holding a search, ignoring case', () => {
    expect(findMatches(RECORDS, 'EL')).toEqual([
      {row: HEADER_ROW, column: 1},
      {row: 0, column: 0},
      {row: 1, column: 0}
    ]);
  });
});

describe('reading a data cell', () => {
  it('pads a short row, and finds the grid cell a CSV offset is in', () => {
    expect(readRecords(readTable('a,b\n1'))).toEqual([
      ['a', 'b'],
      ['1', '']
    ]);
    expect(readRecords(readTable(''))).toEqual([[]]);
    const source = 'name,kelvin\nRigel,12100';
    expect(findFieldAt(readTable(source), source.indexOf('12100'))).toEqual({row: 0, column: 1});
    expect(findFieldAt(readTable(source), 6)).toEqual({row: HEADER_ROW, column: 1});
  });

  it('retains every overflow field in authored row and field order', () => {
    const table = readTable('name,note\nmilo,"comma,value","quote""kept",\nVega,visible,second,last');
    const records = [
      ['name', 'note'],
      ['milo', 'comma,value', 'quote"kept', ''],
      ['Vega', 'visible', 'second', 'last']
    ];
    expect([table.header, ...table.rows].map(row => row.map(field => field.value))).toEqual(records);
    expect(readRecords(table)).toEqual(records);
  });
});

describe('importing a file', () => {
  it('reads CSV or TSV by its name, with any line endings and a byte order mark', () => {
    expect(readTableFile('\uFEFFname,kelvin\r\nVega,9600\r\n', 'more.csv')).toEqual({
      records: [
        ['name', 'kelvin'],
        ['Vega', '9600']
      ]
    });
    expect(readTableFile('name\tkelvin\nVega\t9600', 'more.tsv')).toEqual({
      records: [
        ['name', 'kelvin'],
        ['Vega', '9600']
      ]
    });
    expect(readTableFile('name\n"open', 'bad.csv')).toEqual({
      problem: 'bad.csv can’t be read: A quoted value has no closing quote.'
    });
  });

  it('appends rows by column name, adding a column only the file has', () => {
    expect(
      appendRecords(RECORDS, [
        ['kelvin', 'name', 'mass'],
        ['9600', 'Vega', '2.1']
      ])
    ).toEqual([
      ['name', 'kelvin', 'mass'],
      ['Betelgeuse', '3600', ''],
      ['Rigel', '12100', ''],
      ['Vega', '9600', '2.1']
    ]);
  });
});

describe('canonical column settings', () => {
  it('keeps settings atomic across rename, role changes and replacement', () => {
    const columns = {key: 'name', set: ['kind'], types: [{name: 'kelvin', type: 'number' as const}]};
    expect(renameColumnSettings(columns, 'name', 'star')).toEqual({...columns, key: 'star'});
    expect(dropColumnSettings(columns, 'kelvin')).toEqual({...columns, types: []});
    expect(setColumnType(columns, 'kelvin', undefined)).toEqual({...columns, types: []});
    expect(setColumnSet(columns, 'name', 'set')).toEqual({...columns, key: undefined, set: ['kind', 'name']});
    expect(setColumnKey(columns, 'kind', 'key')).toEqual({...columns, key: 'kind', set: []});
    expect(keepColumnSettings(columns, ['kelvin'])).toEqual({key: undefined, set: [], types: columns.types});
  });

  it('drops a type override when a column becomes a key or fixed set', () => {
    const columns = {key: undefined, set: [], types: [{name: 'id', type: 'number' as const}]};
    expect(setColumnKey(columns, 'id', 'key')).toEqual({key: 'id', set: [], types: []});
    expect(setColumnSet(columns, 'id', 'set')).toEqual({key: undefined, set: ['id'], types: []});
  });

  it('follows external header renames simultaneously and restores their settings with undo', () => {
    const snapshot = {
      source: 'a,b\nmilo,1',
      columns: {key: 'a', set: ['b'], types: [{name: 'a', type: 'text' as const}]}
    };
    const edited = applySourceEdits(snapshot, [
      {from: 0, to: 1, insert: 'b'},
      {from: 2, to: 3, insert: 'a'}
    ]);
    expect(edited).toEqual({
      source: 'b,a\nmilo,1',
      columns: {key: 'b', set: ['a'], types: [{name: 'b', type: 'text'}]}
    });
    expect(undoHistory(recordHistory({past: [], future: []}, snapshot), edited)?.snapshot).toBe(snapshot);
  });

  it('review.duplicate.metadata: source deletion preserves settings for the surviving duplicate', () => {
    const source = 'shared,shared,tail\nfirst,second,kept';
    const snapshot: Parameters<typeof applySourceEdits>[0] = {
      source,
      columns: {
        key: 'shared',
        set: ['shared', 'tail'],
        types: [
          {name: 'shared', type: 'text'},
          {name: 'tail', type: 'text'}
        ]
      }
    };
    const headerFrom = source.indexOf(',shared') + 1;
    const rowFrom = source.indexOf('second,');
    const edited = applySourceEdits(snapshot, [
      {from: headerFrom, to: headerFrom + 'shared,'.length, insert: ''},
      {from: rowFrom, to: rowFrom + 'second,'.length, insert: ''}
    ]);
    expect(edited).toEqual({
      source: 'shared,tail\nfirst,kept',
      columns: {
        key: 'shared',
        set: ['shared', 'tail'],
        types: [
          {name: 'shared', type: 'text'},
          {name: 'tail', type: 'text'}
        ]
      }
    });
  });
});

describe('history', () => {
  it('undoes CSV and metadata together and clears redo after an edit', () => {
    const columns = {key: undefined, set: [], types: []};
    const first = {source: 'a', columns};
    const second = {source: 'b', columns: {...columns, key: 'a'}};
    const history = recordHistory({past: [], future: []}, first);
    const undone = undoHistory(history, second);
    expect(undone?.snapshot).toBe(first);
    expect(redoHistory(undone?.history ?? history, first)?.snapshot).toBe(second);
    expect(recordHistory(undone?.history ?? history, first).future).toEqual([]);
    expect(undoHistory({past: [], future: []}, first)).toBeUndefined();
  });
});

function readTable(source: string) {
  return readDataTable({name: 'table', source, key: undefined, set: [], types: []});
}
