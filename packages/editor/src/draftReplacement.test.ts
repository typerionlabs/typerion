import {BROWSER_HOLDS_NO_FILES} from '@typerionlabs/runtime';
import {expect, test, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {createDraftReplacement} from '#/draftReplacement.ts';
import {createDraftSaver} from '#/draftSaver.ts';
import type {NotebookOpening, NotebookStore, SaveAnswer} from '#/types/host.ts';

/*
 * Constants.
 */

const ORIGINAL_TEXT = notebookText('Original');
const REPLACEMENT_TEXT = notebookText('Replacement');

const OPENING: NotebookOpening = {
  id: 'a',
  text: ORIGINAL_TEXT,
  savedText: ORIGINAL_TEXT,
  version: '1',
  conflict: undefined,
  journals: ['adopted']
};

/*
 * Tests.
 */

test('replacement uses the saved snapshot and installs only the reopened saved text', async () => {
  const {store, saver, install, replaceSaved} = createFixture();
  store.readSaved.mockResolvedValue({
    id: 'a',
    text: REPLACEMENT_TEXT,
    savedText: REPLACEMENT_TEXT,
    version: '2',
    conflict: undefined,
    journals: []
  });
  const replace = vi.fn().mockResolvedValue({version: '2'});
  await replaceSaved(replace);
  expect(replace).toHaveBeenCalledWith({notebookId: 'a', text: ORIGINAL_TEXT, version: '1'});
  expect(install).toHaveBeenCalledWith({
    id: 'a',
    text: REPLACEMENT_TEXT,
    savedText: REPLACEMENT_TEXT,
    version: '2',
    conflict: undefined,
    journals: []
  });
  expect(store.dropJournal.mock.calls).toEqual([['a'], ['a', 'adopted']]);
  saver.edit(() => 'too late');
  saver.leave();
  expect(store.journal).not.toHaveBeenCalled();
});

test('a confirmed replacement may discard edits that predate the operation', async () => {
  const {store, saver, install, replaceSaved} = createFixture();
  saver.edit(() => 'unsaved');
  store.readSaved.mockResolvedValue({
    ...OPENING,
    text: REPLACEMENT_TEXT,
    savedText: REPLACEMENT_TEXT,
    version: '2'
  });
  await replaceSaved(async () => ({version: '2'}));
  expect(store.save).not.toHaveBeenCalled();
  expect(install).toHaveBeenCalledWith(expect.objectContaining({text: REPLACEMENT_TEXT}));
});

test('a failed replacement leaves preexisting unsaved edits available', async () => {
  const {store, saver, replaceSaved} = createFixture();
  const pending = createDeferred<SaveAnswer>();
  store.save.mockReturnValue(pending.promise);
  saver.edit(() => 'unsaved');
  await expect(
    replaceSaved(async () => {
      throw new Error('Failed.');
    })
  ).rejects.toBeInstanceOf(Error);
  expect(saver.readText()).toBe('unsaved');
  expect(store.dropJournal).not.toHaveBeenCalled();
});

test('replacement waits for a dispatched save and observes its confirmed version', async () => {
  const {store, saver, replaceSaved} = createFixture();
  const pending = createDeferred<SaveAnswer>();
  store.save.mockReturnValueOnce(pending.promise);
  saver.edit(() => 'edited');
  saver.leave();
  store.readSaved.mockResolvedValue({
    ...OPENING,
    text: REPLACEMENT_TEXT,
    savedText: REPLACEMENT_TEXT,
    version: '3'
  });
  const replace = vi.fn().mockResolvedValue({version: '3'});
  const result = replaceSaved(replace);
  expect(replace).not.toHaveBeenCalled();
  pending.resolve({kind: 'saved', version: '2'});
  await result;
  expect(replace).toHaveBeenCalledWith({notebookId: 'a', text: 'edited', version: '2'});
});

test('callback failure preserves the draft and permits a later attempt', async () => {
  const {store, saver, install, replaceSaved} = createFixture();
  await expect(
    replaceSaved(async () => {
      throw new Error('Offline.');
    })
  ).rejects.toBeInstanceOf(Error);
  expect(store.dropJournal).not.toHaveBeenCalled();
  expect(install).not.toHaveBeenCalled();
  expect(saver.readSavedSnapshot()).toMatchObject({text: ORIGINAL_TEXT, version: '1'});
  store.readSaved.mockResolvedValue({
    ...OPENING,
    text: REPLACEMENT_TEXT,
    savedText: REPLACEMENT_TEXT,
    version: '2'
  });
  await expect(replaceSaved(async () => ({version: '2'}))).resolves.toBeUndefined();
});

test('edits while the callback is pending reject replacement and preserve the new journal', async () => {
  const {store, saver, install, replaceSaved} = createFixture();
  const callback = createDeferred<{readonly version: string}>();
  const entered = createDeferred<void>();
  const result = replaceSaved(() => {
    entered.resolve();
    return callback.promise;
  });
  await entered.promise;
  saver.edit(() => 'newer');
  saver.leave();
  callback.resolve({version: '2'});
  await expect(result).rejects.toBeInstanceOf(Error);
  expect(store.journal).toHaveBeenCalledWith('a', 'newer', '1');
  expect(store.readSaved).not.toHaveBeenCalled();
  expect(install).not.toHaveBeenCalled();
});

test('edits during the saved read reject replacement without clearing recovery', async () => {
  const {store, saver, install, replaceSaved} = createFixture();
  const reopened = createDeferred<NotebookOpening | undefined>();
  const entered = createDeferred<void>();
  const pendingSave = createDeferred<SaveAnswer>();
  store.save.mockReturnValue(pendingSave.promise);
  store.readSaved.mockImplementation(() => {
    entered.resolve();
    return reopened.promise;
  });
  const result = replaceSaved(async () => ({version: '2'}));
  await entered.promise;
  saver.edit(() => 'newer');
  saver.leave();
  reopened.resolve({...OPENING, version: '2'});
  await expect(result).rejects.toBeInstanceOf(Error);
  expect(store.journal).toHaveBeenCalledWith('a', 'newer', '1');
  expect(store.dropJournal).not.toHaveBeenCalled();
  expect(saver.readSavedSnapshot()).toMatchObject({text: ORIGINAL_TEXT, version: '1'});
  expect(install).not.toHaveBeenCalled();
});

test('a stale owner cannot install or clear a successor journal after reopening', async () => {
  const {owner, store, install, replaceSaved} = createFixture();
  const reopened = createDeferred<NotebookOpening | undefined>();
  const entered = createDeferred<void>();
  store.readSaved.mockImplementation(() => {
    entered.resolve();
    return reopened.promise;
  });
  const result = replaceSaved(async () => ({version: '2'}));
  await entered.promise;
  owner.current = false;
  reopened.resolve({...OPENING, version: '2'});
  await expect(result).rejects.toBeInstanceOf(Error);
  expect(store.dropJournal).not.toHaveBeenCalled();
  expect(install).not.toHaveBeenCalled();
});

test('overlapping replacement and a reopen version race are rejected', async () => {
  const {store, saver, install, replaceSaved} = createFixture();
  const callback = createDeferred<{readonly version: string}>();
  const entered = createDeferred<void>();
  const result = replaceSaved(() => {
    entered.resolve();
    return callback.promise;
  });
  await entered.promise;
  await expect(replaceSaved(async () => ({version: '2'}))).rejects.toBeInstanceOf(Error);
  store.readSaved.mockResolvedValue({...OPENING, version: '3'});
  callback.resolve({version: '2'});
  await expect(result).rejects.toBeInstanceOf(Error);
  expect(saver.readSavedSnapshot()).toMatchObject({text: ORIGINAL_TEXT, version: '1'});
  expect(store.dropJournal).not.toHaveBeenCalled();
  expect(install).not.toHaveBeenCalled();
});

test.each([undefined, {...OPENING, id: 'another', version: '2'}])(
  'a missing or mismatched saved read cannot install a replacement',
  async reopened => {
    const {store, install, replaceSaved} = createFixture();
    store.readSaved.mockResolvedValue(reopened);
    await expect(replaceSaved(async () => ({version: '2'}))).rejects.toBeInstanceOf(Error);
    expect(store.dropJournal).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  }
);

test('reopen failures preserve the old version and journals', async () => {
  const {store, saver, install, replaceSaved} = createFixture();
  store.readSaved.mockRejectedValue(new Error('Read failed.'));
  await expect(replaceSaved(async () => ({version: '2'}))).rejects.toBeInstanceOf(Error);
  expect(saver.readSavedSnapshot()).toMatchObject({text: ORIGINAL_TEXT, version: '1'});
  expect(store.dropJournal).not.toHaveBeenCalled();
  expect(install).not.toHaveBeenCalled();
});

test('unreadable canonical source preserves editable content and recovery', async () => {
  const {store, saver, install, replaceSaved} = createFixture();
  const pending = createDeferred<SaveAnswer>();
  store.save.mockReturnValue(pending.promise);
  saver.edit(() => 'unsaved');
  store.readSaved.mockResolvedValue({...OPENING, text: '\0', savedText: '\0', version: '2'});

  await expect(replaceSaved(async () => ({version: '2'}))).rejects.toBeInstanceOf(Error);

  expect(saver.readText()).toBe('unsaved');
  expect(store.dropJournal).not.toHaveBeenCalled();
  expect(install).not.toHaveBeenCalled();
  saver.discard();
});

/*
 * Helpers.
 */

function notebookText(title: string): string {
  return `---\ntyperion: 1\ntitle: ${JSON.stringify(title)}\nsummary: ''\n---\n`;
}
function createFixture() {
  const owner = {current: true};
  const store = {
    list: vi.fn(),
    readKeptList: vi.fn(),
    subscribe: vi.fn(),
    create: vi.fn(),
    open: vi.fn<NotebookStore['open']>(),
    readSaved: vi.fn<NotebookStore['readSaved']>(),
    save: vi.fn<NotebookStore['save']>().mockResolvedValue({kind: 'saved', version: '2'}),
    journal: vi.fn<NotebookStore['journal']>(),
    dropJournal: vi.fn<NotebookStore['dropJournal']>(),
    remove: vi.fn(),
    readFile: () => Promise.resolve({kind: 'refused', message: BROWSER_HOLDS_NO_FILES})
  } satisfies NotebookStore;
  const checkIsCurrent = () => owner.current;
  const saver = createDraftSaver(store, OPENING, () => undefined, checkIsCurrent);
  const install = vi.fn<(opening: NotebookOpening) => void>();
  const replaceSaved = createDraftReplacement({saver, store, opening: OPENING, checkIsCurrent, install});
  return {owner, store, saver, install, replaceSaved};
}
