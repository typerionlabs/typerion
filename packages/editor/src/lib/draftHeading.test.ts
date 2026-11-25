import {expect, onTestFinished, test} from 'vitest';

import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import {computeDraftHeadingKey, readDraftHeading} from '#/lib/draftHeading.ts';

/*
 * Constants.
 */

const SNAPSHOT_KEY = 'typerion:draft-heading:test';

/*
 * Tests.
 */

test.each([
  '{',
  '{"title":"A heading"}',
  '{"title":3,"summary":"A description"}',
  '{"title":"A heading","summary":3}'
])('ignores an incomplete or malformed heading snapshot: %s', value => {
  sessionStorage.setItem(SNAPSHOT_KEY, value);
  onTestFinished(() => sessionStorage.removeItem(SNAPSHOT_KEY));
  expect(readDraftHeading(SNAPSHOT_KEY)).toBeUndefined();
});

test('the same notebook id in another store cannot read a heading snapshot', () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const first = {...host.store, keptListStorageKey: 'heading-test-first'};
  const second = {...host.store, keptListStorageKey: 'heading-test-second'};
  const firstKey = computeDraftHeadingKey(host, first, SAMPLE_ID, host.paths.edit(SAMPLE_ID))!;
  const secondKey = computeDraftHeadingKey(host, second, SAMPLE_ID, host.paths.edit(SAMPLE_ID))!;
  sessionStorage.setItem(
    firstKey,
    JSON.stringify({title: 'Private heading', summary: 'Private description'})
  );
  onTestFinished(() => sessionStorage.removeItem(firstKey));
  expect(readDraftHeading(firstKey)).toEqual({title: 'Private heading', summary: 'Private description'});
  expect(readDraftHeading(secondKey)).toBeUndefined();
});
