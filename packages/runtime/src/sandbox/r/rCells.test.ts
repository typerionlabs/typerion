import {listRCellImports} from '@typerionlabs/format/cells';
import {describe, expect, test} from 'vite-plus/test';

import {computeRNamespace, describeROutOfMemory} from '#/sandbox/r/rCells.ts';

/*
 * Tests.
 */

describe('computeRNamespace and listRCellImports', () => {
  test('name a dashed cell by underscores in R, and read it back by its own name', () => {
    const namespace = computeRNamespace('fetch-users');
    expect(listRCellImports(`rows <- ${namespace}::rows`)).toEqual(['fetch-users']);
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
