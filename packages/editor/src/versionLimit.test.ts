import {expect, test} from 'vitest';

import {assertNotebookVersionLimit} from '#/versionLimit.ts';

/*
 * Tests.
 */

test.each([NaN, Infinity, 9, 0, -1, 25.5, Number.MAX_SAFE_INTEGER + 1])(
  'rejects an invalid version limit of %s',
  limit => {
    expect(() => assertNotebookVersionLimit(limit)).toThrow(RangeError);
  }
);
