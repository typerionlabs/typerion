import type {DataCell} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {compileDataCell} from '#/dataCells.ts';
import {executeEmittedCell} from '#/emittedCell.fixture.ts';

/*
 * Types.
 */

type ExecutedDataCell = {
  readonly rows: readonly Readonly<Record<string, unknown>>[];
  readonly byProto?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
};

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/*
 * Tests.
 */

describe('compileDataCell', () => {
  it('reads quoted fields with commas, line breaks and doubled quotes as one value each', async () => {
    const {rows} = await executeDataCell(createDataCell('note,count\n"a, ""b""\nc",1\n'));

    expect(rows).toEqual([{note: 'a, "b"\nc', count: 1}]);
  });

  it.each([2, 1200])(
    'preserves own __proto__ values, ordinary columns and key views across %i rows',
    async rowCount => {
      const csvRows = Array.from(
        {length: rowCount},
        (_, index) => `${index === 0 ? '__proto__' : `hello${index}`},${index},yes,2024-01-01,\n`
      ).join('');
      const {rows, byProto} = await executeDataCell({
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
        expect(byProto?.[String(row.__proto__)]).toBe(row);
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

  it('types a column by its most common kind, and a tie as text', () => {
    const {typescript} = compileDataCell(
      createDataCell('tied,checked,when\n1,yes,2024-01-01\nx,No,2024-01-02T10:00Z\n')
    );
    expect(typescript).toContain('readonly tied: string; readonly checked: boolean; readonly when: Date');
  });

  it('keeps every misfit range accurate through a megabyte of rows', () => {
    const header = 'count,id\n';
    const misfit = 'x';
    const row = `${misfit},1\n`;
    const rowCount = MEGABYTE / row.length;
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
  expect(problems).toEqual([]);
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
