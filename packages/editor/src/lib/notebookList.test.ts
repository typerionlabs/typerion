import {expect, test} from 'vitest';

import {computeNotebookList, isOwnedNotebookListCache} from '#/lib/notebookList.ts';

/*
 * Tests.
 */

test('loads newest first, then promotes only new notebooks and the edited open notebook', () => {
  const oldest = {id: 'oldest', title: 'Oldest', editedAt: 1};
  const middle = {id: 'middle', title: 'Middle', editedAt: 2};
  const newest = {id: 'newest', title: 'Newest', editedAt: 3};
  const initial = computeNotebookList(undefined, [oldest, newest, middle], undefined);
  expect(initial.map(row => row.id)).toEqual(['newest', 'middle', 'oldest']);
  const editedElsewhere = {...oldest, title: 'Updated elsewhere', editedAt: 4};
  const refreshed = computeNotebookList(initial, [editedElsewhere, middle, newest], 'middle');
  expect(refreshed).toEqual([newest, middle, editedElsewhere]);
  const editedOpen = {...middle, editedAt: 5};
  const created = {id: 'created', title: 'New notebook', editedAt: 6};
  expect(computeNotebookList(refreshed, [created, editedOpen, editedElsewhere], 'middle')).toEqual([
    created,
    editedOpen,
    editedElsewhere
  ]);
});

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
