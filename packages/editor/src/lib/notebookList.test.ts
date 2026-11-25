import {expect, test} from 'vitest';

import {isOwnedNotebookListCache} from '#/lib/notebookList.ts';

/*
 * Tests.
 */

test('an owner-bound cache exposes its rows only to that owner', () => {
  const cache = {ownerKey: 'first-owner', entries: []};
  expect(isOwnedNotebookListCache(cache, 'first-owner')).toBe(true);
  expect(isOwnedNotebookListCache(cache, 'second-owner')).toBe(false);
});

test.each([undefined, null, [], {ownerKey: 'owner', entries: {}}])(
  'rejects a malformed owner-bound cache: %j',
  cache => {
    expect(isOwnedNotebookListCache(cache, 'owner')).toBe(false);
  }
);
