import {expect, onTestFinished, test} from 'vitest';

import {createDraftSaver} from '#/draftSaver.ts';
import {createDraftSessions} from '#/draftSessions.ts';
import {createMemoryHost, OTHER_ID, SAMPLE_ID} from '#/host.fixture.ts';
import type {NotebookStore} from '#/types/host.ts';

/*
 * Tests.
 */

test('accepted removal retires only the removed store and notebook before another leave can journal it', async () => {
  const sessions = createDraftSessions();
  const first = createJournaledStore();
  const second = createJournaledStore();
  const deleted = await createEditedSaver(first.store, SAMPLE_ID, 'deleted');
  const neighbour = await createEditedSaver(first.store, OTHER_ID, 'neighbour');
  const foreign = await createEditedSaver(second.store, SAMPLE_ID, 'foreign');
  const releaseDeleted = sessions.register(first.store, SAMPLE_ID, deleted.saver.discard);
  const releaseNeighbour = sessions.register(first.store, OTHER_ID, neighbour.saver.discard);
  const releaseForeign = sessions.register(second.store, SAMPLE_ID, foreign.saver.discard);
  onTestFinished(() => {
    releaseDeleted();
    releaseNeighbour();
    releaseForeign();
  });

  await sessions.remove(first.store, SAMPLE_ID);
  deleted.saver.leave();
  neighbour.saver.leave();
  foreign.saver.leave();

  expect(await first.store.open(SAMPLE_ID)).toBeUndefined();
  expect(first.journals.has(SAMPLE_ID)).toBe(false);
  expect((await first.store.open(OTHER_ID))?.text).toBe(neighbour.text);
  expect((await second.store.open(SAMPLE_ID))?.text).toBe(foreign.text);
});

test('refused removal keeps the active saver able to preserve its actual edited content', async () => {
  const sessions = createDraftSessions();
  const backing = createJournaledStore();
  const store: NotebookStore = {
    ...backing.store,
    remove: () => Promise.reject(new Error('Storage refused removal.'))
  };
  const edited = await createEditedSaver(store, SAMPLE_ID, 'must stay');
  const release = sessions.register(store, SAMPLE_ID, edited.saver.discard);
  onTestFinished(release);

  await expect(sessions.remove(store, SAMPLE_ID)).rejects.toThrow('Storage refused removal.');
  edited.saver.leave();

  expect((await backing.store.open(SAMPLE_ID))?.text).toBe(edited.text);
});

test('closing one view does not unregister another live saver for the same notebook', async () => {
  const sessions = createDraftSessions();
  const backing = createJournaledStore();
  const closed = await createEditedSaver(backing.store, SAMPLE_ID, 'closed view');
  const current = await createEditedSaver(backing.store, SAMPLE_ID, 'current view');
  const releaseClosed = sessions.register(backing.store, SAMPLE_ID, closed.saver.discard);
  const releaseCurrent = sessions.register(backing.store, SAMPLE_ID, current.saver.discard);
  onTestFinished(releaseCurrent);
  closed.saver.discard();
  releaseClosed();

  await sessions.remove(backing.store, SAMPLE_ID);
  current.saver.leave();

  expect(await backing.store.open(SAMPLE_ID)).toBeUndefined();
  expect(backing.journals.has(SAMPLE_ID)).toBe(false);
});

/*
 * Helpers.
 */

function createJournaledStore() {
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const journals = new Map<string, string>();
  const store: NotebookStore = {
    ...memory.store,
    journal: (id, text) => {
      journals.set(id, text);
    },
    dropJournal: id => {
      journals.delete(id);
    }
  };
  return {store, journals};
}

/** @sideEffect Starts a real saver whose next leave preserves the supplied edited notebook. */
async function createEditedSaver(store: NotebookStore, id: string, marker: string) {
  const opening = await store.open(id);
  if (opening === undefined) {
    throw new Error('A saver test needs its actual stored notebook.');
  }
  const text = opening.text.replace('```ts', `\`\`\`ts\n// ${marker}`);
  const saver = createDraftSaver(
    store,
    opening,
    () => undefined,
    () => true
  );
  onTestFinished(saver.discard);
  saver.edit(() => text);
  return {saver, text};
}
