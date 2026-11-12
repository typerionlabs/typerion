import type {DataCell} from '@typerionlabs/format';
import {writeCsv} from '@typerionlabs/format/data';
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

/*
 * Tests.
 */

describe('compileDataCell', () => {
  it('reads quoted fields with commas, line breaks and doubled quotes as one value each', async () => {
    const {rows} = await executeDataCell(createDataCell('note,count\n"a, ""b""\nc",1\n'));

    expect(rows).toEqual([{note: 'a, "b"\nc', count: 1}]);
  });

  it('emits exact arbitrary headers and only rows and byKey with original row identities', async () => {
    const values = [
      COLUMN_NAMES.map((_, index) => `left-${index}`),
      COLUMN_NAMES.map((_, index) => `right-${index}`)
    ];
    const module = await executeDataCell({
      ...createDataCell(writeCsv([COLUMN_NAMES, ...values])),
      key: '',
      set: COLUMN_NAMES.slice(1)
    });
    const expected = values.map(row =>
      Object.fromEntries(COLUMN_NAMES.map((name, index) => [name, row[index]]))
    );

    expect(Object.keys(module)).toEqual(['byKey', 'rows']);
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
        note: undefined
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

  it("reports a quote that never closes and a row that doesn't match the header", () => {
    expect(compileDataCell(createDataCell('a,b\n"open,1\n')).problems.map(problem => problem.code)).toEqual([
      'data-shape'
    ]);
    expect(compileDataCell(createDataCell('a,b\n1\n')).problems).toEqual([
      expect.objectContaining({code: 'data-shape', span: {from: 4, to: 5}})
    ]);
  });

  it('retains tied-text warnings and emits checkbox and date values', async () => {
    const header = 'tied,checked,when\n';
    const numberLikeValue = '1';
    const cell = createDataCell(`${header}${numberLikeValue},yes,2024-01-01\nx,No,2024-01-02T10:00Z\n`);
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
      {tied: '1', checked: true, when: new Date('2024-01-01T00:00:00.000Z')},
      {tied: 'x', checked: false, when: new Date('2024-01-02T10:00:00.000Z')}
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
