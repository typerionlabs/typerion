import {expect, test} from 'vite-plus/test';

import {moveMember, moveRecord} from '#/lib/cellRecords.ts';

/*
 * Tests.
 */

test('a renamed cell takes its record and leaves other cells and an absent name alone', () => {
  const records = new Map([
    ['old', 1],
    ['other', 2]
  ]);
  moveRecord(records, 'old', 'new');
  moveRecord(records, 'absent', 'other');
  expect([...records]).toEqual([
    ['other', 2],
    ['new', 1]
  ]);
  const names = new Set(['old', 'other']);
  moveMember(names, 'old', 'new');
  moveMember(names, 'absent', 'other');
  expect([...names]).toEqual(['other', 'new']);
});
