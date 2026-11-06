import {describe, expect, test} from 'vite-plus/test';

import {computeRNamespace, describeROutOfMemory, listRCellImports} from '#/sandbox/r/rCells.ts';

/*
 * Tests.
 */

describe('computeRNamespace and listRCellImports', () => {
  test('name a dashed cell by underscores in R, and read it back by its own name', () => {
    expect(computeRNamespace('fetch-users')).toBe('cell.fetch_users');
    expect(
      listRCellImports(
        [
          'rows <- cell.fetch_users::rows',
          'n <- cell.totals:::count + cell.fetch_users::count',
          'text <- "cell.quoted::nothing"',
          "other <- 'cell.single::nothing'",
          '# cell.commented::nothing',
          'mycell.x::y',
          'f(cell.first_pass::value)'
        ].join('\n')
      )
    ).toEqual(['fetch-users', 'totals', 'first-pass']);
  });
});

describe('describeROutOfMemory', () => {
  test("leads R's allocation failure with what to do, and leaves every other error as it is", () => {
    const error = 'Error in numeric(6e+08): cannot allocate vector of length 600000000';

    expect(describeROutOfMemory(error)).toBe(
      `R ran out of memory: a browser gives it 2 GB at most. Work on less data at once.\n\n${error}`
    );
    expect(describeROutOfMemory('Error: object x not found')).toBe('Error: object x not found');
  });
});
