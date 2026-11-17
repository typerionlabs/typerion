import {expect, test} from 'vitest';

import {readLibraryRecord} from '#/records.ts';

/*
 * Tests.
 */

test('a recorded notebook answers its stored manifest, and only the figures its record holds', async () => {
  const record = await readLibraryRecord('examples', 'stars');

  expect(record?.stored).toMatchObject({version: 2, cells: expect.any(Array)});
  expect(await record?.readFigure('0'.repeat(64))).toBeUndefined();
});

test.each([
  ['an address the library keeps no record of', 'examples', 'nothing'],
  ['a name spelled as an object member', 'examples', 'constructor'],
  ['a path that leaves its folder', 'examples/../examples', 'stars']
])('%s has no record', async (_case, workspace, name) => {
  expect(await readLibraryRecord(workspace, name)).toBeUndefined();
});
