import {afterEach, beforeEach, expect, test, vi} from 'vitest';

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

test('a conflict keeps journaling this page’s text, and Keep mine saves it over the other version', async () => {
  const store = createFakeStore([
    {kind: 'conflict', current: '7'},
    {kind: 'saved', version: '8'}
  ]);
  const states: SaveState[] = [];
  const saver = createDraftSaver(store, OPENING, state => states.push(state));
  saver.edit(() => 'mine');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);

  saver.edit(() => 'mine, edited');
  saver.leave();
  await saver.keepMine();

  expect(store.journal).toHaveBeenCalledWith('a', 'mine, edited', '1');
  expect(store.save.mock.calls).toEqual([
    ['a', 'mine', '1'],
    ['a', 'mine, edited', '7']
  ]);
  expect(states.at(-1)).toEqual({kind: 'saved'});
});

test('a save that failed waits before it is sent again, and says so once', async () => {
  const store = createFakeStore([]);
  store.save.mockRejectedValue(new Error('Storage is down.'));
  const states: SaveState[] = [];
  const saver = createDraftSaver(store, OPENING, state => states.push(state));

  saver.edit(() => 'mine');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS + RESEND_AFTER_FAILURE_MS - 1);
  expect(store.save).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1);
  expect(store.save).toHaveBeenCalledTimes(2);
  expect(states.filter(state => state.kind === 'failed')).toHaveLength(1);
});

test('typing writes the file once, when it rests', async () => {
  const store = createFakeStore([{kind: 'saved', version: '2'}]);
  const readText = vi.fn(() => 'mine');
  const saver = createDraftSaver(store, OPENING, () => undefined);

  for (let key = 0; key < 20; key += 1) {
    saver.edit(readText);
  }
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);

  expect(readText).toHaveBeenCalledTimes(1);
});

test('a save that lands drops the journal this page wrote while out of sight, which holds older text', async () => {
  const store = createFakeStore([{kind: 'saved', version: '2'}]);
  store.save.mockRejectedValueOnce(new Error('Offline.'));
  const saver = createDraftSaver(store, OPENING, () => undefined);
  saver.edit(() => 'older');
  saver.leave();
  await vi.advanceTimersByTimeAsync(0);

  saver.edit(() => 'newer');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);

  expect(store.save).toHaveBeenLastCalledWith('a', 'newer', '1');
  expect(store.dropJournal).toHaveBeenCalledWith('a');
});

/*
 * Helpers.
 */

/** A store whose saves answer `answers` in turn. */
function createFakeStore(answers: readonly SaveAnswer[]) {
  const queue = [...answers];
  return {
    list: vi.fn(),
    readKeptList: vi.fn(),
    subscribe: vi.fn(),
    create: vi.fn(),
    open: vi.fn(),
    save: vi.fn<NotebookStore['save']>(() => Promise.resolve(queue.shift() ?? {kind: 'saved', version: '9'})),
    journal: vi.fn<NotebookStore['journal']>(),
    dropJournal: vi.fn<NotebookStore['dropJournal']>(),
    remove: vi.fn()
  } satisfies NotebookStore;
}
