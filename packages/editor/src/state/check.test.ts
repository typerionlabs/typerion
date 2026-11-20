import {expect, test} from 'vitest';

import {checkLanded, notebookOpened} from '#/state/cells.ts';
import {checkSlice, checkStarted} from '#/state/check.ts';

/*
 * Constants.
 */

const CHECKED = {kind: 'checked', errorCount: 0, notebookProblem: undefined, checkMs: 12} as const;

/*
 * Tests.
 */

test('a recheck keeps the summary it replaces, while the first check stays the first until it lands', () => {
  const opened = checkSlice.reducer(undefined, notebookOpened(['a']));
  expect(checkSlice.reducer(opened, checkStarted())).toEqual({kind: 'checking', previous: undefined});
  const landed = checkSlice.reducer(
    opened,
    checkLanded({cells: {}, summary: CHECKED, valueExports: undefined})
  );
  const again = checkSlice.reducer(landed, checkStarted());
  expect(again).toEqual({kind: 'checking', previous: CHECKED});
  expect(checkSlice.reducer(again, checkStarted())).toBe(again);
});
