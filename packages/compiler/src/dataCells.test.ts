import type {DataCell} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {compileDataCell} from '#/dataCells.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/*
 * Tests.
 */

describe('compileDataCell', () => {
  it('reads quoted fields with commas, line breaks and doubled quotes as one value each', () => {
    const {typescript, problems} = compileDataCell(createDataCell('note,count\n"a, ""b""\nc",1\n'));
    expect(problems).toEqual([]);
    expect(typescript).toContain('{note: "a, \\"b\\"\\nc", count: 1}');
  });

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

  it('writes a long table in parts, so TypeScript can check it', () => {
    const rows = Array.from({length: 1200}, (_, index) => `${index}\n`).join('');
    const {typescript} = compileDataCell(createDataCell(`count\n${rows}`));
    expect(typescript).toContain('export const rows: readonly Row[] = [...part0, ...part1, ...part2];');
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
