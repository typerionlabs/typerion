import {expect, test} from 'vitest';

import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';

/*
 * Constants.
 */

const SANDBOX_ORIGIN = 'http://sandbox.localhost:1';

/*
 * Tests.
 */

test('a memory removal over a version saved past answers changed and keeps the notebook', async () => {
  const {store} = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const opened = (await store.open(SAMPLE_ID))!;
  const saved = await store.save(SAMPLE_ID, 'saved elsewhere', opened.version);

  expect(await store.remove(SAMPLE_ID, {over: opened.version})).toEqual({
    kind: 'changed',
    version: saved.kind === 'saved' ? saved.version : 'missing'
  });
  expect((await store.readSaved(SAMPLE_ID))?.text).toBe('saved elsewhere');
});

test('a memory removal over the current version removes the notebook', async () => {
  const {store} = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const opened = (await store.open(SAMPLE_ID))!;

  expect(await store.remove(SAMPLE_ID, {over: opened.version})).toEqual({kind: 'removed'});
  expect(await store.readSaved(SAMPLE_ID)).toBeUndefined();
});
