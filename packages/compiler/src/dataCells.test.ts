import type {DataCell} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {compileDataCell} from '#/dataCells.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/** Far above a linear pass over a megabyte, and far below a quadratic one. */
const BUDGET_MS = 1000;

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

  it('reads a megabyte of values that misfit their column in linear time', () => {
    const rows = 'x,1\n'.repeat(MEGABYTE / 4);
    const cell = {...createDataCell(`count,id\n${rows}`), types: [{name: 'count', type: 'number'} as const]};
    expect(computeMilliseconds(() => compileDataCell(cell))).toBeLessThan(BUDGET_MS);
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

function computeMilliseconds(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}
