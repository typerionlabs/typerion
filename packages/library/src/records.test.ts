import {readdirSync, readFileSync} from 'node:fs';

import {expect, test} from 'vitest';

import {readLibraryRecord} from '#/records.ts';

/*
 * Constants.
 */

const RECORDS = new URL('records/', import.meta.url);

/** A loopback host, or any origin that names a port, which only the recorder's own servers have. */
const CAPTURE_ORIGIN = /localhost|127\.0\.0\.1|:\/\/[^/"\s]*:\d/u;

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

test('no recorded file names the origin it was recorded from', () => {
  const files = readdirSync(RECORDS, {recursive: true, withFileTypes: true}).filter(entry => entry.isFile());
  const capturing = files
    .map(entry => `${entry.parentPath}/${entry.name}`)
    .filter(path => CAPTURE_ORIGIN.test(readFileSync(path, 'utf8')));

  expect(files.length).toBeGreaterThan(0);
  expect(capturing).toEqual([]);
});
