import {expect, test} from 'vitest';

import {readLibraryRecordedTable} from '#/recordedTables.ts';
import {readLibraryRecord} from '#/records.ts';

/*
 * Tests.
 */

test("a recorded table loads by its hash from its own notebook's record, and from no other", async () => {
  const record = await readLibraryRecord('examples', 'stars');
  const hash = JSON.stringify(record?.stored).match(/"whole":"([0-9a-f]{64})"/u)?.[1];
  if (hash === undefined) {
    throw new Error("The stars' record keeps no whole table.");
  }

  expect(JSON.parse((await readLibraryRecordedTable('examples', 'stars', hash)) ?? 'null')).toBeTypeOf(
    'object'
  );
  expect(await readLibraryRecordedTable('examples', 'orbits', hash)).toBeUndefined();
  expect(await readLibraryRecordedTable('examples', 'stars', 'constructor')).toBeUndefined();
});
