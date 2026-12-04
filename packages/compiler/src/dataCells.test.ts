import type {DataCell} from '@typerionlabs/format';
import {computeKeyLookupName, writeCsv} from '@typerionlabs/format/data';
import {describe, expect, it} from 'vite-plus/test';

import {compileDataCell} from '#/dataCells.ts';
import {executeEmittedCell} from '#/emittedCell.fixture.ts';

/*
 * Types.
 */

type ExecutedDataCell = {
  readonly rows: readonly Readonly<Record<string, unknown>>[];
  readonly byKey?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
};

type DerivedCase = {
  readonly column: string;
  readonly typeName: string;
  readonly lookup: string;
};

/*
 * Constants.
 */

/** Past two of a table's 500-row parts, so misfits land in three of the parts it writes. */
const PARTED_ROW_COUNT = 1001;

const COLUMN_NAMES = [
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
  '*/'
];

const DERIVED_CASES: readonly DerivedCase[] = [
  {column: 'name', typeName: 'Name', lookup: 'byName'},
  {column: 'id', typeName: 'Id', lookup: 'byId'},
  {column: 'star_name', typeName: 'StarName', lookup: 'byStarName'},
  {column: 'ID', typeName: 'ID', lookup: 'byID'}
];

/**
 * Headers that aren't names, or whose derived type name isn't
 * one, as `_1` gives `1`. A dotless `ıd` uppercases to `Id`.
 */
const UNNAMING_HEADERS = ['star name', '2x', '_1', '__', '', '🪐', 'a-b', 'ıd'];

const EXPORTED_TYPE_PATTERN = /^export type (\w+)/gm;

/*
 * Tests.
 */

describe('compileDataCell', () => {
  it('retains blank fields as present null values through JSON', async () => {
    const {rows} = await executeDataCell(createDataCell('label,count,when\nkept,1,2026-11-03\n,,\n'));
    expect(rows[1]).toEqual({label: null, count: null, when: null});
    expect(JSON.parse(JSON.stringify(rows[1]))).toEqual(rows[1]);
  });

  it('reads quoted fields with commas, line breaks and doubled quotes as one value each', async () => {
    const {rows} = await executeDataCell(createDataCell('note,count\n"a, ""b""\nc",1\n'));

    expect(rows).toEqual([{note: 'a, "b"\nc', count: 1}]);
  });

  it('emits exact arbitrary headers, rows and byKey with original row identities, and derives names only from name-like headers', async () => {
    const values = [
      COLUMN_NAMES.map((_, index) => `left-${index}`),
      COLUMN_NAMES.map((_, index) => `right-${index}`)
    ];
    const cell = {
      ...createDataCell(writeCsv([COLUMN_NAMES, ...values])),
      key: '',
      set: COLUMN_NAMES.slice(1)
    };
    const module = await executeDataCell(cell);
    const expected = values.map(row =>
      Object.fromEntries(COLUMN_NAMES.map((name, index) => [name, row[index]]))
    );

    expect(Object.keys(module)).toEqual(['byKey', 'rows']);
    // `Row` from `Row` is the fixed type's, so it is left out.
    expect(listExportedTypes(cell)).toEqual(['Proto', 'Rows', 'ByKey', 'Row']);
    expect(module.rows).toEqual(expected);
    expect(module.byKey?.['left-0']).toBe(module.rows[0]);
    expect(module.byKey?.['right-0']).toBe(module.rows[1]);
  });

  it.each([2, 1200])(
    'preserves own __proto__ values, ordinary columns and key views across %i rows',
    async rowCount => {
      const csvRows = Array.from(
        {length: rowCount},
        (_, index) => `${index === 0 ? '__proto__' : `hello${index}`},${index},yes,2024-01-01,\n`
      ).join('');
      const {rows, byKey} = await executeDataCell({
        ...createDataCell(`__proto__,value,checked,when,note\n${csvRows}`),
        key: '__proto__'
      });
      const expectedRows = Array.from({length: rowCount}, (_, index) => ({
        ['__proto__']: index === 0 ? '__proto__' : `hello${index}`,
        value: index,
        checked: true,
        when: new Date('2024-01-01T00:00:00.000Z'),
        note: null
      }));

      expect(rows).toEqual(expectedRows);
      expect(rows.every(row => Object.getPrototypeOf(row) === Object.prototype)).toBe(true);
      for (const [index, row] of rows.entries()) {
        expect(Object.getOwnPropertyDescriptor(row, '__proto__')).toEqual({
          value: expectedRows[index]?.__proto__,
          enumerable: true,
          configurable: true,
          writable: true
        });
        expect(Object.keys(row)).toEqual(['__proto__', 'value', 'checked', 'when', 'note']);
        expect(byKey?.[String(row.__proto__)]).toBe(row);
      }
    }
  );

  it.each(DERIVED_CASES)(
    'names a key column $column type $typeName and lookup $lookup, the same lookup as byKey',
    async ({column, typeName, lookup}) => {
      const cell = {...createDataCell(`${column},kelvin\nRigel,12100\nBetelgeuse,3600\n`), key: column};
      const module = await executeDataCell(cell);

      expect(computeKeyLookupName(column)).toBe(lookup);
      expect(listExportedTypes(cell)).toEqual([typeName, 'Row']);
      expect(compileDataCell(cell).typescript).toContain(`export type ${typeName} = "Rigel" | "Betelgeuse";`);
      expect(Object.keys(module)).toEqual(['byKey', lookup, 'rows'].toSorted());
      expect(module[lookup as 'byKey']).toBe(module.byKey);
    }
  );

  it.each(UNNAMING_HEADERS)('derives no names from the header %j, and refuses nothing', async column => {
    const cell = {...createDataCell(writeCsv([[column], ['Rigel']])), key: column};
    const module = await executeDataCell(cell);

    expect(computeKeyLookupName(column)).toBeUndefined();
    expect(listExportedTypes(cell)).toEqual(['Row']);
    expect(Object.keys(module)).toEqual(['byKey', 'rows']);
  });

  it.each([
    {key: 'row', set: [], types: ['Row'], values: ['byKey', 'byRow', 'rows']},
    {key: 'key', set: [], types: ['Key', 'Row'], values: ['byKey', 'rows']},
    {key: 'rows', set: [], types: ['Rows', 'Row'], values: ['byKey', 'byRows', 'rows']},
    {
      key: 'star_name',
      set: ['starName'],
      types: ['StarName', 'Row'],
      values: ['byKey', 'byStarName', 'rows']
    },
    {key: 'date', set: [], types: ['Row'], values: ['byDate', 'byKey', 'rows']},
    {key: 'readonly', set: [], types: ['Row'], values: ['byKey', 'byReadonly', 'rows']},
    {key: 'record', set: [], types: ['Row'], values: ['byKey', 'byRecord', 'rows']}
  ])(
    'lets fixed names and the first claim win for a key $key with sets $set',
    async ({key, set, types, values}) => {
      const header = [key, ...set];
      const cell = {...createDataCell(writeCsv([header, header.map(name => `${name}-1`)])), key, set};
      const module = await executeDataCell(cell);

      expect(listExportedTypes(cell)).toEqual(types);
      expect(Object.keys(module)).toEqual(values);
    }
  );

  it('leaves byKey as the only lookup of a key column named key', () => {
    expect(computeKeyLookupName('key')).toBeUndefined();
  });

  it('names each set column type as the union of its values, leaving a blank out', () => {
    const cell = {
      ...createDataCell('kind,star_class\nrocky,G\ngiant,\nrocky,M\n'),
      set: ['kind', 'star_class']
    };
    const {typescript} = compileDataCell(cell);

    expect(typescript).toContain('export type Kind = "rocky" | "giant";');
    expect(typescript).toContain('export type StarClass = "G" | "M";');
  });

  it("reports a quote that never closes and a row that doesn't match the header", () => {
    expect(compileDataCell(createDataCell('a,b\n"open,1\n')).problems.map(problem => problem.code)).toEqual([
      'data-shape'
    ]);
    expect(compileDataCell(createDataCell('a,b\n1\n')).problems).toEqual([
      expect.objectContaining({code: 'data-shape', span: {from: 4, to: 5}})
    ]);
  });

  it('retains tied-text warnings and emits checkbox and date values', async () => {
    const header = 'tied,checked,day,when\n';
    const numberLikeValue = '1';
    const cell = createDataCell(
      `${header}${numberLikeValue},yes,2024-01-01,2024-01-01T10:00Z\nx,No,2024-01-02,2024-01-02T10:00Z\n`
    );
    const {typescript, problems} = compileDataCell(cell);

    expect(problems.map(({severity, code, span}) => ({severity, code, span}))).toEqual([
      {
        severity: 'warning',
        code: 'data-number-as-text',
        span: {from: header.length, to: header.length + numberLikeValue.length}
      }
    ]);
    const {rows} = await executeEmittedCell<ExecutedDataCell>(cell.name, typescript);

    expect(rows).toEqual([
      {
        tied: '1',
        checked: true,
        day: new Date('2024-01-01T00:00:00.000Z'),
        when: new Date('2024-01-01T10:00:00.000Z')
      },
      {
        tied: 'x',
        checked: false,
        day: new Date('2024-01-02T00:00:00.000Z'),
        when: new Date('2024-01-02T10:00:00.000Z')
      }
    ]);
  });

  it('keeps every misfit range accurate through rows the table writes in several parts', () => {
    const header = 'count,id\n';
    const misfit = 'x';
    const row = `${misfit},1\n`;
    const rowCount = PARTED_ROW_COUNT;
    const cell = {
      ...createDataCell(header + row.repeat(rowCount)),
      types: [{name: 'count', type: 'number'} as const]
    };
    const {problems} = compileDataCell(cell);
    expect(problems).toHaveLength(rowCount);
    expect(problems[0]?.span).toEqual({from: header.length, to: header.length + misfit.length});
    const lastField = header.length + (rowCount - 1) * row.length;
    expect(problems.at(-1)?.span).toEqual({from: lastField, to: lastField + misfit.length});
  });
});

/*
 * Helpers.
 */

/** @sideEffect Compiles and executes a data cell with its renderer isolated from the row output. */
async function executeDataCell(cell: DataCell): Promise<ExecutedDataCell> {
  const {typescript, problems} = compileDataCell(cell);
  expect(problems.filter(problem => problem.severity === 'error')).toEqual([]);
  return executeEmittedCell<ExecutedDataCell>(cell.name, typescript);
}

function listExportedTypes(cell: DataCell): readonly string[] {
  return [...compileDataCell(cell).typescript.matchAll(EXPORTED_TYPE_PATTERN)].map(match => match[1] ?? '');
}

function createDataCell(source: string): DataCell {
  return {
    name: 'table',
    source,
    language: 'data',
    key: undefined,
    set: [],
    types: [],
    read: undefined,
    classes: [],
    attributes: [],
    shell: undefined
  };
}
