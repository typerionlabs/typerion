import fc from 'fast-check';
import {describe, expect, it} from 'vite-plus/test';

import {COLUMN_NAME} from '#/columnName.fixture.ts';
import {
  normalizeCheckbox,
  parseCsv,
  parsePastedText,
  readDataTable,
  readTableFile,
  summarizeSelection,
  writeCsv,
  writeTsv
} from '#/data.ts';
import type {DataSettings} from '#/data.ts';

const EMPTY_SETTINGS: DataSettings = {key: undefined, set: [], types: []};

const CSV_FILE_PROPERTY_RUNS = 200;
const CSV_FILE_PROPERTY_SEED = 0x71b022;

const CLIPBOARD_PROPERTY_RUNS = 200;
const CLIPBOARD_PROPERTY_SEED = 0x31ce09;

describe('portable CSV', () => {
  it('round trips commas, escaped quotes and embedded line breaks without trimming', () => {
    const records = [
      ['name', 'note'],
      [' milo ', 'a, "quote"\nand a line']
    ];
    expect(parseCsv(writeCsv(records)).records.map(row => row.map(field => field.value))).toEqual(records);
    expect(parsePastedText(writeTsv(records))).toEqual(records);
    expect(parsePastedText('x\t"open\r\ny\tz')).toEqual([
      ['x', '"open'],
      ['y', 'z']
    ]);
  });

  it('quotes a lone blank clipboard payload so it remains one field', () => {
    const text = writeTsv([['']]);
    expect(text).toBe('""');
    expect(parsePastedText(text)).toEqual([['']]);
  });

  it('keeps leading, interior, consecutive and trailing blank clipboard rows', () => {
    const records = [[''], ['first'], [''], [''], ['last'], ['']];
    expect(parsePastedText(writeTsv(records))).toEqual(records);
  });

  it('recognizes CSV separators outside quoted tab-containing fields', () => {
    expect(parsePastedText('"left\tright",42')).toEqual([['left\tright', '42']]);
  });

  it('round trips a comma-containing single-column clipboard value', () => {
    const records = [['a,b'], ['keep']];
    expect(parsePastedText(writeTsv(records))).toEqual(records);
  });

  it('keeps distinct CR and LF names and original quoted CR and CRLF payloads', () => {
    const records = [
      ['two\rlines', 'two\nlines', 'two\r\nlines', 'quote"name'],
      ['raw\rvalue', 'raw\nvalue', 'raw\r\nvalue', 'comma,\tquote"']
    ];

    expect(parsePastedText(writeTsv(records))).toEqual(records);
  });

  it('round trips every valid Unicode clipboard name without interpreting percent text', () => {
    fc.assert(
      fc.property(COLUMN_NAME, name => {
        const records = [[name], ['literal%00%0D%2520']];

        expect(parsePastedText(writeTsv(records))).toEqual(records);
      }),
      {
        numRuns: CLIPBOARD_PROPERTY_RUNS,
        seed: CLIPBOARD_PROPERTY_SEED,
        examples: [
          [''],
          ['\0'],
          ['\r'],
          ['\r\n'],
          ['\uFEFFname'],
          ['%'],
          ['%00'],
          ['%20'],
          ['%2520'],
          ['%zz'],
          ['"quoted"'],
          ['with\ttab'],
          ['🪐']
        ]
      }
    );
  });

  it.each([
    {recordBreak: '\r\n', delimiter: ','},
    {recordBreak: '\r', delimiter: ','},
    {recordBreak: '\r\n', delimiter: '\t'},
    {recordBreak: '\r', delimiter: '\t'}
  ])('recognizes structural records without changing quoted tabs or CRLF: %j', ({recordBreak, delimiter}) => {
    const source = `name${delimiter}note${recordBreak}"left\tright"${delimiter}"one\r\ntwo"${recordBreak}`;

    expect(parsePastedText(source)).toEqual([
      ['name', 'note'],
      ['left\tright', 'one\r\ntwo']
    ]);
  });
});

describe('data table validation', () => {
  it('provides inferred and overridden types plus grid-addressable errors', () => {
    const table = read('count,checked,when\n1,yes,2024-02-29\n2,no,2024-03-01\nx,maybe,2024-02-30', {
      ...EMPTY_SETTINGS,
      types: [
        {name: 'count', type: 'number'},
        {name: 'checked', type: 'boolean'},
        {name: 'when', type: 'date'}
      ]
    });
    expect(table.columns.map(({type, inferred}) => ({type, inferred}))).toEqual([
      {type: 'number', inferred: 'number'},
      {type: 'boolean', inferred: 'boolean'},
      {type: 'date', inferred: 'date'}
    ]);
    expect(
      table.issues
        .filter(issue => issue.code === 'data-misfit')
        .map(({row, column, fixType, misfitAt}) => ({row, column, fixType, misfitAt}))
    ).toEqual([
      {row: 2, column: 0, fixType: 'text', misfitAt: '2:0'},
      {row: 2, column: 1, fixType: 'text', misfitAt: '2:1'},
      {row: 2, column: 2, fixType: 'text', misfitAt: '2:2'}
    ]);
  });

  it('reports ragged rows, unknown metadata and duplicate decoded headers', () => {
    const table = read('a,a,not-valid\n1,2', {...EMPTY_SETTINGS, key: 'missing'});
    expect(table.issues.map(issue => issue.code)).toEqual(
      expect.arrayContaining(['data-shape', 'data-unknown-column', 'data-header'])
    );
    expect(table.columns.map(column => column.isValid)).toEqual([true, false, true]);
    expect(table.rows[0]).toHaveLength(2);
  });

  it('accepts unique decoded key and set headers without derived-name restrictions', () => {
    const names = [
      '',
      'first name',
      'a:b',
      '%',
      '%20',
      '"quoted"',
      '`tick`',
      '{brace}',
      'line\nbreak',
      '🪐',
      '__proto__',
      'Row',
      'rows',
      'byKey',
      'Date',
      'Readonly',
      'Record',
      '_1',
      'a_b',
      'a__b',
      '*/'
    ];
    const source = writeCsv([names, names.map((_, index) => `value-${index}`)]);
    const table = read(source, {key: '', set: names.slice(1), types: []});

    expect(table.issues).toEqual([]);
    expect(table.columns.map(({name, role, isValid}) => ({name, role, isValid}))).toEqual(
      names.map((name, index) => ({name, role: index === 0 ? 'key' : 'set', isValid: true}))
    );
  });

  it('keeps key and set values as text, rejects duplicate or blank keys, and preserves proto names', () => {
    const table = read('__proto__,kind\n__proto__,001\nx,002\nx,003\n,004', {
      key: '__proto__',
      set: ['kind'],
      types: []
    });
    expect(table.columns.map(column => column.type)).toEqual(['text', 'text']);
    expect(table.issues.filter(issue => issue.code === 'data-key').map(issue => issue.row)).toEqual([2, 3]);
    expect(table.header[0]?.value).toBe('__proto__');
    expect(table.rows[0]?.[0]?.value).toBe('__proto__');
  });

  it('retains finite-set cardinality warnings', () => {
    const many = read('kind\n' + Array.from({length: 21}, (_, index) => `v${index}`).join('\n'), {
      ...EMPTY_SETTINGS,
      set: ['kind']
    });
    expect(many.issues).toEqual([expect.objectContaining({severity: 'warning', row: -1, column: 0})]);
  });

  it.each(['01', '+1', '.5', '1.', 'Infinity', 'NaN'])('does not accept %s as a decimal number', value => {
    const table = read(`n\n${value}`, {...EMPTY_SETTINGS, types: [{name: 'n', type: 'number'}]});
    expect(table.issues).toEqual([expect.objectContaining({code: 'data-misfit', row: 0, column: 0})]);
  });

  it('refuses mixed calendar days and timestamps before a homogeneous native column can promote a day', () => {
    const table = read('when\n2026-11-03\n2026-11-03T00:15Z');
    expect(table.issues).toEqual([
      expect.objectContaining({severity: 'error', code: 'data-temporal-kind', row: -1, column: 0})
    ]);
  });

  it.each(['2024-02-30', '2023-02-29', '2024-01-01T10:00'])(
    'does not accept %s as a real zoned date',
    value => {
      const table = read(`when\n${value}`, {...EMPTY_SETTINGS, types: [{name: 'when', type: 'date'}]});
      expect(table.issues).toEqual([expect.objectContaining({code: 'data-misfit'})]);
    }
  );
});

describe('typed clipboard values and summaries', () => {
  it('normalizes checkbox words without changing values that need correction', () => {
    expect(['yes', 'NO', '✓', '0', 'maybe', ''].map(normalizeCheckbox)).toEqual([
      'true',
      'false',
      'true',
      'false',
      'maybe',
      ''
    ]);
  });

  it('summarizes numbers, blanks and a typed misfit in the selected range', () => {
    expect(
      summarizeSelection([
        {value: '10', type: 'number'},
        {value: '2.5', type: 'number'},
        {value: '', type: 'number'},
        {value: 'x', type: 'number'}
      ]).text
    ).toBe('4 values · sum 12.5 · 1 blank · 1 isn’t a number');
  });
});

describe('strict CSV and TSV file imports', () => {
  it.each([
    ['short.csv', 'name,count\nmilo', 1],
    ['long.csv', 'name,count\nmilo,1,extra', 3],
    ['short.tsv', 'name\tcount\nmilo', 1],
    ['long.tsv', 'name\tnote\nmilo\t"one\nline"\textra', 3]
  ])('refuses ragged %s without offering a truncated or padded table', (name, text, width) => {
    const [header, row] = parseCsv(text, name.endsWith('.tsv') ? '\t' : ',').records;
    expect([header?.length, row?.length]).toEqual([2, width]);
    expect(readTableFile(text, name)).toEqual({problem: expect.any(String)});
  });

  it('preserves quoted CRLF values while recognizing file BOM and record CRLF', () => {
    const records = [
      ['name', 'note'],
      ['milo', 'one\r\ntwo']
    ];
    const source = '\uFEFFname\tnote\r\nmilo\t"one\r\ntwo"\r\n';

    expect(readTableFile(source, 'notes.tsv')).toEqual({records});
  });

  it.each([
    ['names.csv', ','],
    ['names.tsv', '\t']
  ])('imports every valid Unicode name from its raw %s export', (fileName, delimiter) => {
    fc.assert(
      fc.property(COLUMN_NAME, name => {
        const records = [[name], ['literal%00%0D%2520']];

        expect(readTableFile(writeCsv(records, delimiter), fileName)).toEqual({records});
      }),
      {
        numRuns: CSV_FILE_PROPERTY_RUNS,
        seed: CSV_FILE_PROPERTY_SEED,
        examples: [
          [''],
          ['\0'],
          ['\r'],
          ['\r\n'],
          ['\uFEFFname'],
          ['%20'],
          ['"quoted"'],
          ['two\nlines'],
          ['with\ttab'],
          ['🪐']
        ]
      }
    );
  });
});

describe('ambiguous imported headers', () => {
  it.each(['name,name\nmilo,other', '"name",name\nmilo,other', '__proto__,"__proto__"\na,b'])(
    'refuses decoded duplicates in %s',
    source => {
      const name = source.startsWith('__proto__') ? '__proto__' : 'name';
      expect(parseCsv(source).records[0]?.map(field => field.value)).toEqual([name, name]);
      expect(readTableFile(source, 'duplicate.csv')).toEqual({problem: expect.any(String)});
    }
  );

  it('retains a single prototype-named column and all of its values', () => {
    expect(readTableFile('__proto__,value\n__proto__,1\nmilo,2', 'prototype.csv')).toEqual({
      records: [
        ['__proto__', 'value'],
        ['__proto__', '1'],
        ['milo', '2']
      ]
    });
  });
});

function read(source: string, settings: DataSettings = EMPTY_SETTINGS) {
  return readDataTable({name: 'observations', source, ...settings});
}
