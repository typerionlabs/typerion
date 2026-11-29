import {NotebookWriteError} from '@typerionlabs/format';
import {BROWSER_HOLDS_NO_FILES} from '@typerionlabs/runtime';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {createDraftSaver, RESEND_AFTER_FAILURE_MS, SAVE_DELAY_MS} from '#/draftSaver.ts';
import type {SaveState} from '#/draftSaver.ts';
import type {NotebookOpening, NotebookStore, SaveAnswer} from '#/types/host.ts';

/*
 * Constants.
 */

const OPENING: NotebookOpening = {
  id: 'a',
  text: 'v1',
  savedText: 'v1',
  version: '1',
  conflict: undefined,
  journals: []
};

/*
 * Tests.
 */

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('a saver is settled only with nothing unsaved: no edit waiting, no save going, no conflict open', async () => {
  const saving = createDeferred<SaveAnswer>();
  const store = createFakeStore([{kind: 'conflict', current: '7'}]);
  store.save.mockImplementationOnce(() => saving.promise);
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  expect(saver.checkIsSettled()).toBe(true);
  saver.edit(() => 'mine');
  expect(saver.checkIsSettled()).toBe(false);
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
  expect(store.save).toHaveBeenCalledOnce();
  expect(saver.checkIsSettled()).toBe(false);
  saving.resolve({kind: 'saved', version: '2'});
  await vi.advanceTimersByTimeAsync(0);
  expect(saver.checkIsSettled()).toBe(true);
  saver.edit(() => 'mine, again');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
  expect(saver.checkIsSettled()).toBe(false);
  // The conflict over this edit is unsaved text, which a newer version mustn't replace.
  expect(saver.checkHasUnsavedText()).toBe(true);
  expect(saver.readVersion()).toBe('2');
  const closed = createDraftSaver(
    createFakeStore([]),
    OPENING,
    () => undefined,
    () => false
  );
  expect(closed.checkIsSettled()).toBe(false);
  const pending = createDraftSaver(
    {...createFakeStore([]), readIsCreationPending: () => true},
    OPENING,
    () => undefined,
    () => true
  );
  expect(pending.checkIsSettled()).toBe(false);
  expect(pending.checkHasUnsavedText()).toBe(false);
});

test('a conflict keeps journaling this page’s text, and Keep mine saves it over the other version', async () => {
  const store = createFakeStore([
    {kind: 'conflict', current: '7'},
    {kind: 'saved', version: '8'}
  ]);
  const states: SaveState[] = [];
  const saver = createDraftSaver(
    store,
    OPENING,
    state => states.push(state),
    () => true
  );
  saver.edit(() => 'mine');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);

  saver.edit(() => 'mine, edited');
  saver.leave();
  await saver.keepMine();

  expect(store.journal).toHaveBeenCalledWith('a', 'mine, edited', '1');
  expect(store.save).toHaveBeenLastCalledWith('a', 'mine, edited', '7', {reason: 'conflict'});
  expect(states.at(-1)).toEqual({kind: 'saved'});
});

test('serialization errors during Keep mine preserve the conflict and allow a corrected retry', async () => {
  const store = createFakeStore([{kind: 'saved', version: '3'}]);
  const onState = vi.fn();
  const saver = createDraftSaver(store, {...OPENING, conflict: '2'}, onState, () => true);
  saver.edit(() => {
    throw new NotebookWriteError('duplicate-cell-name', 'Duplicate name.');
  });
  await saver.keepMine();
  expect(onState).toHaveBeenLastCalledWith({kind: 'conflict', current: '2', problem: 'Duplicate name.'});
  expect(store.save).not.toHaveBeenCalled();

  saver.edit(() => 'corrected');
  await saver.keepMine();
  expect(store.save).toHaveBeenLastCalledWith('a', 'corrected', '2', {reason: 'conflict'});
  expect(onState).toHaveBeenLastCalledWith({kind: 'saved'});
});

test('a refused Keep mine preserves the conflict and allows a corrected retry', async () => {
  const store = createFakeStore([
    {kind: 'refused', message: 'Not allowed.'},
    {kind: 'saved', version: '3'}
  ]);
  const onState = vi.fn();
  const saver = createDraftSaver(store, {...OPENING, conflict: '2'}, onState, () => true);
  saver.edit(() => 'mine');
  await saver.keepMine();
  expect(store.save).toHaveBeenLastCalledWith('a', 'mine', '2', {reason: 'conflict'});
  expect(onState).toHaveBeenLastCalledWith({kind: 'conflict', current: '2', problem: 'Not allowed.'});

  saver.edit(() => 'corrected');
  await saver.keepMine();
  expect(store.save).toHaveBeenLastCalledWith('a', 'corrected', '2', {reason: 'conflict'});
  expect(onState).toHaveBeenLastCalledWith({kind: 'saved'});
});

test.each(['succeeds', 'fails'] as const)(
  'repeated lifecycle events retain adopted recoveries when journaling %s',
  outcome => {
    const store = createFakeStore([]);
    const journals = new Map([
      ['own', 'earlier'],
      ['other', 'alternative']
    ]);
    store.journal.mockImplementation((_id, text) => {
      if (outcome === 'succeeds') {
        journals.set('own', text);
      }
    });
    store.dropJournal.mockImplementation((_id, key) => {
      journals.delete(key ?? 'own');
    });
    const saver = createDraftSaver(
      store,
      {...OPENING, text: 'earlier', conflict: '2', journals: ['own', 'other']},
      () => undefined,
      () => true
    );
    saver.edit(() => 'newer');
    saver.leave();
    saver.leave();
    expect(journals.get('own')).toBe(outcome === 'succeeds' ? 'newer' : 'earlier');
    expect(journals.get('other')).toBe('alternative');
  }
);

test('a confirmed save preserves a newer journal when an adopted key belongs to this page', async () => {
  const pending = createDeferred<SaveAnswer>();
  const store = createFakeStore([]);
  const journals = new Map([
    ['own', 'recovered'],
    ['other', 'alternative']
  ]);
  store.save.mockReturnValueOnce(pending.promise);
  store.journal.mockImplementation((_id, text) => {
    journals.set('own', text);
  });
  store.dropJournal.mockImplementation((_id, key) => {
    journals.delete(key ?? 'own');
  });
  const saver = createDraftSaver(
    store,
    {...OPENING, journals: ['own', 'other']},
    () => undefined,
    () => true
  );
  saver.edit(() => 'first');
  saver.leave();
  saver.edit(() => 'newer');
  saver.leave();
  const suspended = saver.suspend();
  pending.resolve({kind: 'saved', version: '2'});
  await suspended;
  expect(journals.get('own')).toBe('newer');
  expect(journals.get('other')).toBe('alternative');
});

test('a save that failed waits before it is sent again, and says so once', async () => {
  const store = createFakeStore([]);
  store.save.mockRejectedValue(new Error('Storage is down.'));
  const states: SaveState[] = [];
  const saver = createDraftSaver(
    store,
    OPENING,
    state => states.push(state),
    () => true
  );

  saver.edit(() => 'mine');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS + RESEND_AFTER_FAILURE_MS - 1);
  expect(store.save).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1);
  expect(store.save).toHaveBeenCalledTimes(2);
  expect(states.filter(state => state.kind === 'failed')).toHaveLength(1);
});

test('suspension cancels the retry and resumption keeps its delay', async () => {
  const store = createFakeStore([]);
  store.save.mockRejectedValue(new Error('Offline.'));
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  saver.edit(() => 'mine');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
  await saver.suspend();
  await vi.advanceTimersByTimeAsync(RESEND_AFTER_FAILURE_MS);
  expect(store.save).toHaveBeenCalledTimes(1);
  saver.resume();
  await vi.advanceTimersByTimeAsync(RESEND_AFTER_FAILURE_MS - 1);
  expect(store.save).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(store.save).toHaveBeenCalledTimes(2);
});

test('typing writes the file once, when it rests', async () => {
  const store = createFakeStore([{kind: 'saved', version: '2'}]);
  const readText = vi.fn(() => 'mine');
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );

  for (let key = 0; key < 20; key += 1) {
    saver.edit(readText);
  }
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);

  expect(readText).toHaveBeenCalledTimes(1);
});

test('a save that lands drops the journal this page wrote while out of sight, which holds older text', async () => {
  const store = createFakeStore([{kind: 'saved', version: '2'}]);
  store.save.mockRejectedValueOnce(new Error('Offline.'));
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  saver.edit(() => 'older');
  saver.leave();
  await vi.advanceTimersByTimeAsync(0);

  saver.edit(() => 'newer');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);

  expect(store.save).toHaveBeenLastCalledWith('a', 'newer', '1');
  expect(store.dropJournal).toHaveBeenCalledWith('a');
});

test('save waits for the in-flight text and then saves edits made during it', async () => {
  const first = createDeferred<SaveAnswer>();
  const second = createDeferred<SaveAnswer>();
  const store = createFakeStore([]);
  store.save.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  saver.edit(() => 'B');
  saver.leave();
  saver.edit(() => 'C');
  const saved = saver.save();
  first.resolve({kind: 'saved', version: '2'});
  await vi.waitFor(() => expect(store.save).toHaveBeenCalledTimes(2));
  expect(store.save).toHaveBeenLastCalledWith('a', 'C', '2');
  second.resolve({kind: 'saved', version: '3'});
  await expect(saved).resolves.toEqual({notebookId: 'a', text: 'C', version: '3'});
});

test('reverting during an in-flight save journals and then saves the revert', async () => {
  const first = createDeferred<SaveAnswer>();
  const store = createFakeStore([{kind: 'saved', version: '3'}]);
  store.save.mockReturnValueOnce(first.promise);
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  saver.edit(() => 'B');
  saver.leave();
  saver.edit(() => 'v1');
  saver.leave();
  expect(store.journal).toHaveBeenLastCalledWith('a', 'v1', '1');
  first.resolve({kind: 'saved', version: '2'});
  await expect(saver.save()).resolves.toEqual({notebookId: 'a', text: 'v1', version: '3'});
  expect(store.save.mock.calls).toEqual([
    ['a', 'B', '1'],
    ['a', 'v1', '2']
  ]);
});

test('a locally held notebook starts in saving state while creation is unconfirmed', () => {
  const store = {...createFakeStore([]), readIsCreationPending: () => true};
  const onState = vi.fn();
  const saver = createDraftSaver(store, OPENING, onState, () => true);
  saver.start();
  expect(onState).toHaveBeenLastCalledWith({kind: 'saving'});
});

test('an unconfirmed creation cannot produce a saved snapshot until the store confirms it', async () => {
  let isPending = true;
  const store = {
    ...createFakeStore([]),
    readIsCreationPending: (id: string) => id === OPENING.id && isPending
  };
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  await expect(saver.save()).rejects.toBeInstanceOf(Error);
  expect(() => saver.readSavedSnapshot()).toThrow();
  isPending = false;
  await expect(saver.save()).resolves.toEqual({notebookId: 'a', text: 'v1', version: '1'});
});

test('a creation pending when a write finishes cannot be reported as a confirmed snapshot', async () => {
  const pending = createDeferred<SaveAnswer>();
  let isPending = false;
  const store = {...createFakeStore([]), readIsCreationPending: () => isPending};
  store.save.mockReturnValueOnce(pending.promise);
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  saver.edit(() => 'B');
  const saving = saver.save();
  const rejected = expect(saving).rejects.toBeInstanceOf(Error);
  isPending = true;
  pending.resolve({kind: 'saved', version: '2'});
  await rejected;
});

test('a store without pending creation still confirms an unchanged notebook immediately', async () => {
  const saver = createDraftSaver(
    createFakeStore([]),
    OPENING,
    () => undefined,
    () => true
  );
  await expect(saver.save()).resolves.toEqual({notebookId: 'a', text: 'v1', version: '1'});
});

test.each([{kind: 'refused', message: 'Not allowed.'} as const, {kind: 'conflict', current: '2'} as const])(
  'save rejects a %s answer',
  async answer => {
    const store = createFakeStore([answer]);
    const saver = createDraftSaver(
      store,
      OPENING,
      () => undefined,
      () => true
    );
    saver.edit(() => 'B');
    await expect(saver.save()).rejects.toBeInstanceOf(Error);
    expect(saver.readSavedSnapshot()).toEqual({notebookId: 'a', text: 'v1', version: '1'});
  }
);

test('save rejects serialization and network failures without reporting an optimistic snapshot', async () => {
  const store = createFakeStore([]);
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  saver.edit(() => {
    throw new NotebookWriteError('duplicate-cell-name', 'Duplicate name.');
  });
  await expect(saver.save()).rejects.toBeInstanceOf(Error);
  store.save.mockRejectedValueOnce(new Error('Offline.'));
  saver.edit(() => 'B');
  await expect(saver.save()).rejects.toBeInstanceOf(Error);
  expect(saver.readSavedSnapshot()).toEqual({notebookId: 'a', text: 'v1', version: '1'});
});

test('suspend waits for Keep mine and blocks another write until resumed', async () => {
  const pending = createDeferred<SaveAnswer>();
  const store = createFakeStore([]);
  store.save.mockReturnValueOnce(pending.promise);
  const saver = createDraftSaver(
    store,
    {...OPENING, conflict: '2'},
    () => undefined,
    () => true
  );
  saver.edit(() => 'B');
  const keeping = saver.keepMine();
  const suspended = saver.suspend();
  saver.edit(() => 'C');
  saver.leave();
  await saver.keepMine();
  expect(store.save).toHaveBeenCalledTimes(1);
  pending.resolve({kind: 'saved', version: '3'});
  await Promise.all([keeping, suspended]);
  expect(store.save).toHaveBeenCalledTimes(1);
  saver.resume();
  await expect(saver.save()).resolves.toMatchObject({text: 'C'});
});

test('inactive completion cannot remove a successor journal or report state', async () => {
  const pending = createDeferred<SaveAnswer>();
  const store = createFakeStore([]);
  store.save.mockReturnValueOnce(pending.promise);
  const owner = {current: true};
  const onState = vi.fn();
  const saver = createDraftSaver(store, {...OPENING, journals: ['old']}, onState, () => owner.current);
  saver.edit(() => 'B');
  saver.leave();
  store.dropJournal.mockClear();
  onState.mockClear();
  owner.current = false;
  pending.resolve({kind: 'saved', version: '2'});
  await pending.promise;
  await Promise.resolve();
  expect(store.dropJournal).not.toHaveBeenCalled();
  expect(onState).not.toHaveBeenCalled();
  await expect(saver.save()).rejects.toBeInstanceOf(Error);
});

test('a discarded conflict cannot write, journal or report a late Keep mine completion', async () => {
  const pending = createDeferred<SaveAnswer>();
  const store = createFakeStore([]);
  store.save.mockReturnValueOnce(pending.promise);
  const onState = vi.fn();
  const saver = createDraftSaver(store, {...OPENING, conflict: '2'}, onState, () => true);
  saver.edit(() => 'mine');
  const keeping = saver.keepMine();
  saver.discard();
  saver.leave();
  await saver.keepMine();
  pending.resolve({kind: 'saved', version: '3'});
  await keeping;
  await vi.advanceTimersByTimeAsync(RESEND_AFTER_FAILURE_MS + SAVE_DELAY_MS);
  expect(store.save).toHaveBeenCalledTimes(1);
  expect(store.journal).not.toHaveBeenCalled();
  expect(store.dropJournal).not.toHaveBeenCalled();
  expect(onState).not.toHaveBeenCalled();
  await expect(saver.save()).rejects.toBeInstanceOf(Error);
});

test('a conflict opening pairs the saved text with the confirmed current version', () => {
  const saver = createDraftSaver(
    createFakeStore([]),
    {...OPENING, text: 'recovery', conflict: '7'},
    () => undefined,
    () => true
  );
  expect(saver.readSavedSnapshot()).toEqual({notebookId: 'a', text: 'v1', version: '7'});
});

test('an install settles the saver at the installed version, with no save sent and no journal written', async () => {
  const refused: SaveAnswer = {kind: 'refused', message: 'Storage is full.'};
  const store = createFakeStore([refused, refused]);
  const states: SaveState[] = [];
  const saver = createDraftSaver(
    store,
    {...OPENING, text: 'recovered', journals: ['older-page']},
    state => states.push(state),
    () => true
  );
  saver.start();
  await vi.advanceTimersByTimeAsync(0);
  saver.leave();
  await saver.suspend();
  expect(store.journal).toHaveBeenCalledOnce();
  store.save.mockClear();
  store.journal.mockClear();
  saver.edit(() => 'the install, as its own edits wrote it');

  saver.markInstalled('5', 'installed');
  saver.resume();
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2);

  expect(store.save).not.toHaveBeenCalled();
  expect(store.journal).not.toHaveBeenCalled();
  expect(store.dropJournal).toHaveBeenCalledWith('a', 'older-page');
  expect(store.dropJournal).toHaveBeenCalledWith('a');
  expect(saver.checkIsSettled()).toBe(true);
  expect(saver.readVersion()).toBe('5');
  expect(saver.readSavedSnapshot()).toEqual({notebookId: 'a', text: 'installed', version: '5'});
  expect(states.at(-1)).toEqual({kind: 'saved'});
  saver.edit(() => 'mine');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
  expect(store.save).toHaveBeenCalledExactlyOnceWith('a', 'mine', '5');
});

test('a recording in a tab that only followed a newer version saves nothing', async () => {
  const store = createFakeStore([]);
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  saver.start();
  await saver.suspend();
  saver.markInstalled('2', 'v2');
  saver.resume();

  saver.record(() => 'v2 with columns');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2);

  expect(store.save).not.toHaveBeenCalled();
});

test("an edited draft saves a recording without moving its revision, which guards the person's edits", async () => {
  const store = createFakeStore([]);
  const saver = createDraftSaver(
    store,
    OPENING,
    () => undefined,
    () => true
  );
  saver.edit(() => 'mine');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
  const revision = saver.readRevision();

  saver.record(() => 'mine with columns');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);

  expect(saver.readRevision()).toBe(revision);
  expect(store.save).toHaveBeenLastCalledWith('a', 'mine with columns', '9');
});

/*
 * Helpers.
 */

/** A store whose saves answer `answers` in turn. */
test('a stopped saver never saves, journals or reports again, and ignores a save that lands after it', async () => {
  const pending = createDeferred<SaveAnswer>();
  const store = createFakeStore([]);
  store.save.mockReturnValueOnce(pending.promise);
  const onState = vi.fn();
  const saver = createDraftSaver(store, OPENING, onState, () => true);
  saver.edit(() => 'sent');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
  expect(store.save).toHaveBeenCalledTimes(1);
  onState.mockClear();

  saver.stop();
  saver.edit(() => 'half');
  saver.leave();
  saver.resume();
  pending.resolve({kind: 'saved', version: '2'});
  await vi.advanceTimersByTimeAsync(RESEND_AFTER_FAILURE_MS + SAVE_DELAY_MS);
  expect(store.save).toHaveBeenCalledTimes(1);
  expect(store.journal).not.toHaveBeenCalled();
  expect(store.dropJournal).not.toHaveBeenCalled();
  expect(onState).not.toHaveBeenCalled();
  expect(saver.checkIsSettled()).toBe(false);
  expect(saver.readVersion()).toBe('1');
});

function createFakeStore(answers: readonly SaveAnswer[]) {
  const queue = [...answers];
  return {
    list: vi.fn(),
    readKeptList: vi.fn(),
    subscribe: vi.fn(),
    create: vi.fn(),
    open: vi.fn(),
    readSaved: vi.fn(),
    save: vi.fn<NotebookStore['save']>(() => Promise.resolve(queue.shift() ?? {kind: 'saved', version: '9'})),
    journal: vi.fn<NotebookStore['journal']>(),
    dropJournal: vi.fn<NotebookStore['dropJournal']>(),
    remove: vi.fn(),
    readFile: () => Promise.resolve({kind: 'refused', message: BROWSER_HOLDS_NO_FILES})
  } satisfies NotebookStore;
}
