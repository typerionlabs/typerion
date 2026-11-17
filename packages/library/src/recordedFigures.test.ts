import {expect, test} from 'vitest';

import {readLibraryRecordedFigure} from '#/recordedFigures.ts';
import {readLibraryRecord} from '#/records.ts';

/*
 * Tests.
 */

test("a recorded figure loads by its hash from its own notebook's record, and from no other", async () => {
  const record = await readLibraryRecord('examples', 'charts');
  const hash = JSON.stringify(record?.stored).match(/"kind":"figure","hash":"([0-9a-f]{64})"/u)?.[1];
  if (hash === undefined) {
    throw new Error("The charts' record keeps no figure.");
  }

  expect(JSON.parse((await readLibraryRecordedFigure('examples', 'charts', hash)) ?? 'null')).toBeTypeOf(
    'object'
  );
  expect(await readLibraryRecordedFigure('examples', 'stars', hash)).toBeUndefined();
  expect(await readLibraryRecordedFigure('examples', 'charts', 'constructor')).toBeUndefined();
});
