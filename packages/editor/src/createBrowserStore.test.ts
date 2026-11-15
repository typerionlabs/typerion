import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {describeLargeFile, MAX_DATA_FILE_BYTES} from '@typerionlabs/runtime';
import {formatFileSize} from '@typerionlabs/ui/fileSize';
import {afterEach, beforeEach, expect, onTestFinished, test, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {createClosedPageStore, resetBrowserStore} from '#/browserStore.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {createDraftSaver} from '#/draftSaver.ts';
import type {SaveState} from '#/draftSaver.ts';
import {StorageBusy, StoreRefusal} from '#/storeRefusal.ts';
import type {NotebookStore} from '#/types/host.ts';

/*
 * Constants.
 */

/** Long enough for a second notice of one change to arrive, were one sent. */
const LATE_NOTICE_MS = 50;

/** The store's own limit on a transaction's wait to start. */
const TRANSACTION_START_LIMIT_MS = 10_000;

/** Frames to wait for the store to start its bound, which comes once IndexedDB has opened. */
const BOUND_WAIT_FRAMES = 300;

/** The two stored markers, exactly as a later reader parses them. */
const PENDING_MARKER = '0';
const RETIRED_MARKER = '1';

const QUOTA_CHUNK_CHARACTERS = 64 * 1024;
const QUOTA_KEY_PREFIX = 'deletion-quota:';

/*
 * Tests.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(resetBrowserStore);

test("a browser holding an earlier Typerion's drafts opens the store, without those drafts", async () => {
  await replaceWithEarlierDatabase();
  const store = createBrowserStore();

  expect(await store.list()).toEqual([]);
  const {id} = await store.create();
  expect(await store.open(id)).toBeDefined();
  expect(await listStoreNames()).toEqual(['drafts']);
});

test('a saved edit is what a new page opens', async () => {
  const {id} = await createBrowserStore().create();
  const opened = await createBrowserStore().open(id);
  const edited = `${opened!.text}\n`;

  await createBrowserStore().save(id, edited, opened!.version);

  const reopened = await createBrowserStore().open(id);
  expect(reopened?.text).toBe(edited);
});

test('a notebook’s file is refused in a sentence fit to show, since this browser keeps none', async () => {
  const {id} = await createBrowserStore().create();

  expect(await createBrowserStore().readFile(id, '1', 'a'.repeat(64))).toEqual({
    kind: 'refused',
    message: 'This browser holds no notebook files yet.'
  });
});

test('the most a notebook’s file can be reads as the page shows a file’s size', () => {
  expect(describeLargeFile('data/stars.csv')).toContain(
    ` is larger than ${formatFileSize(MAX_DATA_FILE_BYTES)}, the most`
  );
});

test('a new notebook answers the version a first save names', async () => {
  const store = createBrowserStore();
  const created = await store.create();

  expect(await store.save(created.id, 'first edit', created.version)).toEqual({kind: 'saved', version: '2'});
});

test('a notebook created at a chosen id is kept there, listed, and seen by another tab', async () => {
  const id = 'abcdefghijklmnop';
  const notebook = readNotebookFile(
    "---\ntyperion: 1\ntitle: Orbits\nsummary: ''\n---\n\nFirst.\n"
  ).notebook!;
  const otherTab = createBrowserStore();
  const heard = vi.fn();
  onTestFinished(otherTab.subscribe(heard));

  expect(await createBrowserStore().create(notebook, {id})).toEqual({id, version: '1'});

  expect((await otherTab.open(id))?.text).toBe(writeNotebookFile(notebook));
  await vi.waitFor(() => expect(heard).toHaveBeenCalled());
  expect((await otherTab.list()).map(summary => summary.id)).toContain(id);
});

test('an id with a page’s unsaved work is refused in words fit to show, and nothing is written', async () => {
  const id = 'bbbbbbbbbbbbbbbb';
  createClosedPageStore().journal(id, 'Unsent work', '1');

  await expect(createBrowserStore().create(undefined, {id})).rejects.toThrow(
    new StoreRefusal('This browser already has unsaved work for a notebook with this id.')
  );

  expect(await rawGet(id)).toBeUndefined();
});

test('creating at a held id refuses without changing its source or journals', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const saved = (await store.readSaved(id))!;
  createClosedPageStore().journal(id, 'Unsent private edits', saved.version);
  const journals = Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(id)));
  expect(Object.values(journals).some(value => value.includes('Unsent private edits'))).toBe(true);

  await expect(store.create(undefined, {id})).rejects.toBeInstanceOf(StoreRefusal);

  expect(await store.readSaved(id)).toEqual(saved);
  expect(Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(id)))).toEqual(
    journals
  );
});

test('creating at an id with a corrupt row refuses without replacing it', async () => {
  const id = 'efghijklmnopqrst';
  const row = {id, text: 'Private source with damaged metadata'};
  const store = createBrowserStore();
  await rawPut(row);
  try {
    await expect(store.create(undefined, {id})).rejects.toBeInstanceOf(StoreRefusal);
    expect(await rawGet(id)).toEqual(row);
  } finally {
    await store.remove(id);
  }
});

test('a concurrent deletion keeps a create at its id from bringing it back', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const [removed, created] = await Promise.allSettled([
    store.remove(id),
    createBrowserStore().create(undefined, {id})
  ]);

  expect(removed.status).toBe('fulfilled');
  expect(created.status).toBe('rejected');
  expect(await rawGet(id)).toBeUndefined();
});

test('concurrent creates at one id accept exactly one notebook', async () => {
  const id = 'bcdefghijklmnopq';
  const titles = ['First contender', 'Second contender'];
  const results = await Promise.allSettled(
    titles.map(title => createBrowserStore().create(computeTitled(title), {id}))
  );
  const accepted = results.flatMap((result, index) => (result.status === 'fulfilled' ? [index] : []));

  expect(accepted).toHaveLength(1);
  expect((await createBrowserStore().readSaved(id))?.text).toContain(titles[accepted[0]]);
});

test.each(['abcdefghijklmno', 'abcdefghijklmnopq', 'Abcdefghijklmnop', 'abcdefghijklmno.'])(
  'creating at the malformed id %s is refused before anything is written',
  async id => {
    const storage = Object.fromEntries(Object.entries(localStorage));
    await expect(createBrowserStore().create(undefined, {id})).rejects.toThrow(
      new StoreRefusal("This isn't a notebook's id.")
    );
    expect(await rawGet(id)).toBeUndefined();
    expect(Object.fromEntries(Object.entries(localStorage))).toEqual(storage);
  }
);

test.each([
  ['0', 'cdefghijklmnopqr'],
  ['1', 'defghijklmnopqrs'],
  ['', 'fghijklmnopqrstu'],
  ['unknown', 'ghijklmnopqrstuv']
])('creating at an id with retirement marker %s is refused even without a row', async (marker, id) => {
  const key = `typerion:draft-retired:${id}`;
  localStorage.setItem(key, marker);

  await expect(createBrowserStore().create(undefined, {id})).rejects.toBeInstanceOf(StoreRefusal);

  expect(await rawGet(id)).toBeUndefined();
  expect(localStorage.getItem(key)).toBe(marker);
});

test('creating at an id refuses when retirement metadata is unavailable while IndexedDB remains writable', async () => {
  const id = 'hijklmnopqrstuvw';
  const key = `typerion:draft-retired:${id}`;
  const getItem = localStorage.getItem.bind(localStorage);
  const reading = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(name => {
    if (name === key) {
      throw new DOMException('Storage is unavailable', 'SecurityError');
    }
    return getItem(name);
  });
  try {
    await expect(createBrowserStore().create(undefined, {id})).rejects.toThrow();
  } finally {
    reading.mockRestore();
  }
  expect(await rawGet(id)).toBeUndefined();
});

test('a corrupt journal still reserves its notebook id', async () => {
  const id = 'bbbbbbbbbbbbbbbb';
  const key = `typerion:draft-journal:${id}:abandoned`;
  const value = '{not json';
  localStorage.setItem(key, value);
  await expect(createBrowserStore().create(undefined, {id})).rejects.toBeInstanceOf(StoreRefusal);
  expect(await rawGet(id)).toBeUndefined();
  expect(localStorage.getItem(key)).toBe(value);
});

test('creating refuses when journal keys cannot be enumerated', async () => {
  const id = 'bbbbbbbbbbbbbbbb';
  const key = `typerion:draft-journal:${id}:abandoned`;
  localStorage.setItem(key, 'private work');
  const enumeration = vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
    throw new DOMException('Storage is unavailable', 'SecurityError');
  });
  await expect(createBrowserStore().create(undefined, {id})).rejects.toThrow(
    "This browser couldn't check for unsaved work, so the notebook wasn't added."
  );
  enumeration.mockRestore();
  expect(await rawGet(id)).toBeUndefined();
  expect(localStorage.getItem(key)).toBe('private work');
});

test('deleting refuses when the retirement marker cannot be read', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const saved = await store.readSaved(id);
  const key = `typerion:draft-retired:${id}`;
  const getItem = localStorage.getItem.bind(localStorage);
  const reading = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(name => {
    if (name === key) {
      throw new DOMException('Storage is unavailable', 'SecurityError');
    }
    return getItem(name);
  });
  await expect(store.remove(id)).rejects.toThrow("This browser couldn't delete the notebook");
  reading.mockRestore();
  expect(await store.readSaved(id)).toEqual(saved);
});

test('reading saved text leaves recovery journals untouched and returns the persisted version', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = (await store.open(id))!;
  const saved = await store.save(id, 'saved elsewhere', opened.version);
  expect(saved.kind).toBe('saved');
  if (saved.kind !== 'saved') {
    throw new Error('Expected a saved version.');
  }
  createClosedPageStore().journal(id, 'recovery', opened.version);
  createClosedPageStore().journal(id, 'saved elsewhere', opened.version);
  const journals = Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(id)));

  expect(await store.readSaved(id)).toEqual({
    id,
    text: 'saved elsewhere',
    savedText: 'saved elsewhere',
    version: saved.version,
    conflict: undefined,
    journals: []
  });
  expect(Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(id)))).toEqual(
    journals
  );
  expect(await store.open(id)).toMatchObject({text: 'recovery', conflict: saved.version});
});

test('a save over a version another tab replaced is a conflict, and changes nothing', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  const saved = await store.save(id, `${opened!.text}\n`, opened!.version);

  const stale = await store.save(id, 'stale', opened!.version);

  expect(stale).toEqual({kind: 'conflict', current: saved.kind === 'saved' ? saved.version : ''});
  expect((await store.open(id))?.text).toBe(`${opened!.text}\n`);
});

test("a closing page's journal is what the next page opens, and says so when another tab saved first", async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  store.journal(id, 'journaled', opened!.version);
  expect(await store.open(id)).toMatchObject({text: 'journaled', conflict: undefined});

  store.dropJournal(id);
  const other = await store.save(id, 'saved elsewhere', opened!.version);
  store.journal(id, 'journaled late', opened!.version);

  expect(await store.open(id)).toMatchObject({
    text: 'journaled late',
    savedText: 'saved elsewhere',
    version: opened!.version,
    conflict: other.kind === 'saved' ? other.version : 'missing'
  });
});

test('deleting a notebook prevents another page from journaling its dirty source on leave', async () => {
  const deletingPage = createBrowserStore();
  const editingPage = createBrowserStore();
  const {id} = await deletingPage.create();
  const opening = (await editingPage.open(id))!;
  const deletedSource = 'private-deleted-source-marker';
  const saver = createDraftSaver(
    editingPage,
    opening,
    () => undefined,
    () => true
  );
  onTestFinished(() => saver.discard());

  const unrelated = await deletingPage.create();
  const unrelatedOpening = (await editingPage.open(unrelated.id))!;
  const unrelatedSaved = 'unrelated saved data';
  const unrelatedJournal = 'unrelated recovery data';
  expect((await deletingPage.save(unrelated.id, unrelatedSaved, unrelatedOpening.version)).kind).toBe(
    'saved'
  );
  editingPage.journal(unrelated.id, unrelatedJournal, unrelatedOpening.version);
  expect((await editingPage.save(unrelated.id, unrelatedJournal, unrelatedOpening.version)).kind).toBe(
    'conflict'
  );
  const unrelatedStorage = Object.fromEntries(
    Object.entries(localStorage).filter(([key]) => key.includes(unrelated.id))
  );
  expect(Object.values(unrelatedStorage).some(value => value.includes(unrelatedJournal))).toBe(true);

  editingPage.journal(id, deletedSource, opening.version);
  saver.edit(() => deletedSource);
  expect(Object.values(localStorage).some(value => value.includes(deletedSource))).toBe(true);
  await deletingPage.remove(id);
  expect(await deletingPage.readSaved(id)).toBeUndefined();
  expect(Object.values(localStorage).some(value => value.includes(deletedSource))).toBe(false);

  saver.leave();
  await saver.suspend();

  expect(await editingPage.readSaved(id)).toBeUndefined();
  expect(Object.values(localStorage).some(value => value.includes(deletedSource))).toBe(false);
  expect((await deletingPage.readSaved(unrelated.id))?.savedText).toBe(unrelatedSaved);
  expect(
    Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(unrelated.id)))
  ).toEqual(unrelatedStorage);
});

test('quota filling during deletion cannot let another page keep the deleted source again', async () => {
  const deletingPage = createBrowserStore();
  const editingPage = createBrowserStore();
  const {id} = await deletingPage.create();
  const opening = (await editingPage.open(id))!;
  const deletedSource = 'quota-deleted-private-source';
  editingPage.journal(id, `${deletedSource}${' '.repeat(QUOTA_CHUNK_CHARACTERS)}`, opening.version);
  const deletion = vi.spyOn(IDBObjectStore.prototype, 'delete');
  deletion.mockImplementationOnce(function (this: IDBObjectStore, key) {
    deletion.mockRestore();
    fillRecoveryStorage();
    return this.delete(key);
  });
  onTestFinished(clearQuotaFill);

  await deletingPage.remove(id);
  expect(await deletingPage.readSaved(id)).toBeUndefined();
  editingPage.journal(id, deletedSource, opening.version);

  expect(Object.values(localStorage).some(value => value.includes(deletedSource))).toBe(false);
});

test.each([
  ['full', "This browser couldn't delete the notebook, so it's still here. This browser's storage is full."],
  ['refused', "This browser couldn't delete the notebook, so it's still here."]
] as const)(
  'storage %s for the marker refuses deletion and leaves the notebook as it was',
  async (refusal, words) => {
    const store = createBrowserStore();
    const {id} = await store.create();
    const opening = (await store.open(id))!;
    store.journal(id, 'preserved private source', opening.version);
    const journals = Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(id)));
    const kept = store.readKeptList();
    refuseMarker(id, refusal);

    await expect(store.remove(id)).rejects.toThrow(new StoreRefusal(words));

    vi.restoreAllMocks();
    clearQuotaFill();
    expect(await store.readSaved(id)).toMatchObject({text: opening.savedText, version: opening.version});
    expect(Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(id)))).toEqual(
      journals
    );
    expect(store.readKeptList()).toEqual(kept);
  }
);

test('a removal stores the pending marker before its delete and the retired marker after', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const marked: {atDelete: string | null} = {atDelete: null};
  const deletion = vi.spyOn(IDBObjectStore.prototype, 'delete');
  deletion.mockImplementationOnce(function (this: IDBObjectStore, key) {
    marked.atDelete = localStorage.getItem(`typerion:draft-retired:${id}`);
    deletion.mockRestore();
    return this.delete(key);
  });

  await store.remove(id);

  expect(marked.atDelete).toBe(PENDING_MARKER);
  expect(localStorage.getItem(`typerion:draft-retired:${id}`)).toBe(RETIRED_MARKER);
});

test.each(['open', 'list'] as const)(
  'a notebook a removal’s crashed tab left pending still journals, and its %s clears the marker',
  async meeting => {
    const store = createBrowserStore();
    const {id, version} = await store.create();
    const key = `typerion:draft-retired:${id}`;
    await crashRemoval(store, id);

    store.journal(id, 'edits after a crashed removal', version);
    const isJournaled = Object.values(localStorage).some(value =>
      value.includes('edits after a crashed removal')
    );
    const markerWhileJournaling = localStorage.getItem(key);
    const kept = await findKept(store, id, meeting);
    const markerAfterMeeting = localStorage.getItem(key);

    // Soft, so a failure reports both halves: the edit kept under the stale marker, and the marker cleared.
    expect.soft(markerWhileJournaling).toBe(PENDING_MARKER);
    expect.soft(isJournaled).toBe(true);
    expect.soft(markerAfterMeeting).toBeNull();
    expect(kept).toBe(id);
    expect(await store.readSaved(id)).toMatchObject({version});
  }
);

test('a journal write under a pending marker keeps the edit and leaves the marker alone', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  const key = `typerion:draft-retired:${id}`;
  await crashRemoval(store, id);

  store.journal(id, 'edits under a pending marker', version);

  expect(Object.values(localStorage).some(value => value.includes('edits under a pending marker'))).toBe(
    true
  );
  expect(localStorage.getItem(key)).toBe(PENDING_MARKER);
});

test('a pending marker whose draft is gone is retired by the next removal', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  await store.remove(id);
  localStorage.setItem(`typerion:draft-retired:${id}`, PENDING_MARKER);

  expect(await store.remove(id)).toEqual({kind: 'removed'});

  expect(localStorage.getItem(`typerion:draft-retired:${id}`)).toBe(RETIRED_MARKER);
});

test('a removal whose delete aborted never clears the pending marker of a second removal in flight', async () => {
  const firstTab = createBrowserStore();
  const secondTab = createBrowserStore();
  const {id} = await firstTab.create();
  const key = `typerion:draft-retired:${id}`;
  const firstDelete = new EventTarget();
  Object.defineProperty(firstDelete, 'error', {value: new DOMException('Aborted', 'AbortError')});
  const markedAtCommit = createDeferred<string | null>();
  const deletion = vi.spyOn(IDBObjectStore.prototype, 'delete');
  // The first tab's delete aborts its transaction, but its tab hears of it only once the second's has begun.
  deletion.mockImplementationOnce(function (this: IDBObjectStore) {
    this.transaction.abort();
    return firstDelete as IDBRequest<undefined>;
  });
  deletion.mockImplementationOnce(function (this: IDBObjectStore, key) {
    deletion.mockRestore();
    firstDelete.dispatchEvent(new Event('error'));
    const deleting = this.delete(key);
    deleting.addEventListener('success', () =>
      markedAtCommit.resolve(localStorage.getItem(`typerion:draft-retired:${id}`))
    );
    return deleting;
  });

  const first = firstTab.remove(id);
  first.catch(() => undefined);
  const second = secondTab.remove(id);

  await expect(first).rejects.toThrow('Aborted');
  expect(await second).toEqual({kind: 'removed'});
  expect(await markedAtCommit.promise).toBe(PENDING_MARKER);
  expect(localStorage.getItem(key)).toBe(RETIRED_MARKER);
});

test('a marker this code cannot read never lets a removal delete the notebook or hide its edits', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opening = (await store.open(id))!;
  const marker = '{"version":2}';
  localStorage.setItem(`typerion:draft-retired:${id}`, marker);

  await expect(store.remove(id)).rejects.toThrow(
    new StoreRefusal("This browser couldn't delete the notebook, so it's still here.")
  );
  store.journal(id, 'edits kept under a newer marker', opening.version);

  expect(await store.readSaved(id)).toMatchObject({version: opening.version});
  expect((await store.list()).map(summary => summary.id)).toContain(id);
  expect(localStorage.getItem(`typerion:draft-retired:${id}`)).toBe(marker);
  expect(Object.values(localStorage).some(value => value.includes('edits kept under a newer marker'))).toBe(
    true
  );
});

test('a removal over a version another page saved past answers changed, and changes nothing', async () => {
  const livePage = createBrowserStore();
  const savingPage = createBrowserStore();
  const {id} = await livePage.create();
  const opened = (await livePage.open(id))!;
  livePage.journal(id, 'live page edits', opened.version);
  createClosedPageStore().journal(id, 'closed page edits', opened.version);
  const saved = await savingPage.save(id, 'saved elsewhere', opened.version);
  const kept = await livePage.readSaved(id);
  const storage = Object.fromEntries(Object.entries(localStorage));

  const removal = await livePage.remove(id, {over: opened.version});

  expect(removal).toEqual({kind: 'changed', version: saved.kind === 'saved' ? saved.version : 'missing'});
  expect(await livePage.readSaved(id)).toEqual(kept);
  expect(Object.fromEntries(Object.entries(localStorage))).toEqual(storage);
  expect(localStorage.getItem(`typerion:draft-retired:${id}`)).toBeNull();
  expect(Object.values(localStorage).some(value => value.includes('live page edits'))).toBe(true);
});

test('a removal over the current version removes the notebook and its journals', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = (await store.open(id))!;
  createClosedPageStore().journal(id, 'closed page edits', opened.version);

  expect(await store.remove(id, {over: opened.version})).toEqual({kind: 'removed'});

  expect(await rawGet(id)).toBeUndefined();
  expect(localStorage.getItem(`typerion:draft-retired:${id}`)).toBe(RETIRED_MARKER);
  expect(Object.values(localStorage).some(value => value.includes('closed page edits'))).toBe(false);
  expect(store.readKeptList().map(summary => summary.id)).not.toContain(id);
});

test('a removal without a version removes even after another page saved', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = (await store.open(id))!;
  await createBrowserStore().save(id, 'saved elsewhere', opened.version);

  expect(await store.remove(id)).toEqual({kind: 'removed'});

  expect(await rawGet(id)).toBeUndefined();
  expect(localStorage.getItem(`typerion:draft-retired:${id}`)).toBe(RETIRED_MARKER);
});

test.each([
  ['no marker', undefined],
  ['a pending marker', '0']
])('a removal over a version with no notebook and %s writes nothing', async (_, marker) => {
  const id = 'ijklmnopqrstuvwx';
  if (marker !== undefined) {
    localStorage.setItem(`typerion:draft-retired:${id}`, marker);
  }
  const storage = Object.fromEntries(Object.entries(localStorage));

  expect(await createBrowserStore().remove(id, {over: '1'})).toEqual({kind: 'removed'});

  expect(Object.fromEntries(Object.entries(localStorage))).toEqual(storage);
});

test('a journal written just after a create at its id is called refuses the create', async () => {
  const id = 'jklmnopqrstuvwxy';

  const creating = createBrowserStore().create(undefined, {id});
  createClosedPageStore().journal(id, 'Unsent work', '1');

  await expect(creating).rejects.toThrow(
    new StoreRefusal('This browser already has unsaved work for a notebook with this id.')
  );
  expect(await rawGet(id)).toBeUndefined();
});

test('a save held behind another tab’s transaction is given up as busy, and never lands later', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  const releaseHold = await holdDraftStore();
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(async () => {
    vi.useRealTimers();
    await releaseHold();
  });

  const saving = store.save(id, 'held edit', version);
  saving.catch(() => undefined);
  await waitForTimer();
  await vi.advanceTimersByTimeAsync(TRANSACTION_START_LIMIT_MS);

  await expect(saving).rejects.toThrow(
    new StorageBusy("This browser's storage is busy. Try again in a moment.")
  );
  await releaseHold();
  expect(await store.readSaved(id)).toMatchObject({version});
});

test('the kept list holds every draft, newest first, for a page to draw before IndexedDB answers', async () => {
  const store = createBrowserStore();
  const first = await store.create();
  // A later millisecond, so the two can't tie.
  await new Promise(resolve => setTimeout(resolve, 2));
  const second = await store.create();

  expect(
    createBrowserStore()
      .readKeptList()
      .map(summary => summary.id)
  ).toEqual([second.id, first.id]);

  await store.remove(second.id);
  expect(
    createBrowserStore()
      .readKeptList()
      .map(summary => summary.id)
  ).toEqual([first.id]);
});

test('a raw canonical save leaves its journal untouched for the saver to resolve', async () => {
  const store = createClosedPageStore();
  const {id} = await store.create();
  const opened = (await store.open(id))!;
  store.journal(id, 'newer recovery', opened.version);

  const saved = await store.save(id, 'saved', opened.version);

  expect(await createBrowserStore().open(id)).toMatchObject({
    text: 'newer recovery',
    savedText: 'saved',
    version: opened.version,
    conflict: saved.kind === 'saved' ? saved.version : 'missing'
  });
});

test("another tab's save leaves a closed tab's journal a conflict to ask about, and replaces nothing", async () => {
  const closedTab = createClosedPageStore();
  const savingTab = createBrowserStore();
  const {id} = await savingTab.create();
  const opened = await savingTab.open(id);
  closedTab.journal(id, 'closed tab', opened!.version);

  const saved = await savingTab.save(id, 'saving tab', opened!.version);

  expect(await createBrowserStore().open(id)).toMatchObject({
    text: 'closed tab',
    savedText: 'saving tab',
    version: opened!.version,
    conflict: saved.kind === 'saved' ? saved.version : 'missing'
  });
});

test('a journal of the text a save kept is dropped', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  store.journal(id, 'same', opened!.version);

  await store.save(id, 'same', opened!.version);

  expect(await store.open(id)).toMatchObject({text: 'same', savedText: 'same', conflict: undefined});
});

test('full local storage never fails a draft IndexedDB kept, nor a journal', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    expect(() => store.journal(id, 'lost', opened!.version)).not.toThrow();
    await expect(store.save(id, 'kept', opened!.version)).resolves.toMatchObject({kind: 'saved'});
    await expect(store.create()).resolves.toMatchObject({id: expect.any(String)});
  } finally {
    setItem.mockRestore();
  }
});

test('a save rewrites its own row of the kept list, without reading every draft', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll');

  const notebook = readNotebookFile(opened!.text).notebook!;
  await store.save(id, writeNotebookFile({...notebook, title: 'Renamed'}), opened!.version);

  expect(getAll).not.toHaveBeenCalled();
  expect(store.readKeptList()).toMatchObject([{id, title: 'Renamed'}]);
});

test('a kept record whose id could not name a sandbox is never listed', async () => {
  await rawPut({id: 'evil.example.com', text: '', title: 'Evil', editedAt: 0, version: 1});
  vi.spyOn(console, 'error').mockImplementation(() => undefined);

  expect(await createBrowserStore().list()).toEqual([]);
});

test('a change is heard once in the tab that made it', async () => {
  const store = createBrowserStore();
  const onChange = vi.fn();
  const stop = store.subscribe(onChange);

  await store.create();
  await vi.waitFor(() => expect(onChange).toHaveBeenCalled());
  await new Promise(resolve => setTimeout(resolve, LATE_NOTICE_MS));
  stop();

  expect(onChange).toHaveBeenCalledTimes(1);
});

test("a reload saves a closed page's journal once, so a later reload never offers its older text", async () => {
  const closed = createClosedPageStore();
  const {id} = await closed.create();
  closed.journal(id, 'journaled', (await closed.open(id))!.version);
  const reloaded = createBrowserStore();
  const states: SaveState[] = [];
  const saver = createDraftSaver(
    reloaded,
    (await reloaded.open(id))!,
    state => states.push(state),
    () => true
  );
  saver.start();
  // Waits on the saver, since an `open` would itself drop a journal holding the saved text.
  await vi.waitFor(() => expect(states.at(-1)?.kind).toBe('saved'));

  saver.edit(() => 'edited after');
  saver.leave();
  await vi.waitFor(() => expect(states.filter(state => state.kind === 'saved')).toHaveLength(2));

  expect(await createBrowserStore().open(id)).toMatchObject({text: 'edited after', conflict: undefined});
});

test('a save that lands keeps the newer journal written while it was on its way', async () => {
  // The second save never lands, as when the page is ended mid-save.
  const real = createClosedPageStore();
  const {id} = await real.create();
  const opened = (await real.open(id))!;
  const saves: Promise<unknown>[] = [];
  const store: NotebookStore = {
    ...real,
    save: (...args) => {
      const pending = saves.length === 0 ? real.save(...args) : new Promise<never>(() => undefined);
      saves.push(pending);
      return pending as ReturnType<NotebookStore['save']>;
    }
  };
  const saver = createDraftSaver(
    store,
    opened,
    () => undefined,
    () => true
  );
  saver.edit(() => 'older');
  saver.leave();
  saver.edit(() => 'newer');
  saver.leave();
  await saves[0];

  expect(await createBrowserStore().open(id)).toMatchObject({text: 'newer', conflict: undefined});
});

test('a retired save cannot rebase its successor’s journal', async () => {
  const real = createClosedPageStore();
  const {id} = await real.create();
  const opening = (await real.open(id))!;
  const writes: Promise<unknown>[] = [];
  const store: NotebookStore = {
    ...real,
    save: (...args) => {
      const pending = real.save(...args);
      writes.push(pending);
      return pending;
    }
  };
  const owner = {current: true};
  const saver = createDraftSaver(
    store,
    opening,
    () => undefined,
    () => owner.current
  );
  saver.edit(() => 'old owner');
  saver.leave();
  owner.current = false;
  real.journal(id, 'successor', opening.version);
  await writes[0];

  expect(await real.open(id)).toMatchObject({
    text: 'successor',
    savedText: 'old owner',
    version: opening.version,
    conflict: expect.any(String)
  });
});

test("one tab's save never drops another tab's journal", async () => {
  const first = createBrowserStore();
  const second = createClosedPageStore();
  const {id} = await first.create();
  const firstSaver = createDraftSaver(
    first,
    (await first.open(id))!,
    () => undefined,
    () => true
  );
  const secondSaver = createDraftSaver(
    second,
    (await second.open(id))!,
    () => undefined,
    () => true
  );
  firstSaver.edit(() => 'first');
  firstSaver.leave();
  await waitForSaved(first, id, 'first');
  secondSaver.edit(() => 'second');
  secondSaver.leave();

  firstSaver.edit(() => 'first again');
  firstSaver.leave();
  await waitForSaved(first, id, 'first again');

  expect(await createBrowserStore().open(id)).toMatchObject({text: 'second', conflict: expect.any(String)});
});

test('a second Keep mine while the first is on its way sends nothing', async () => {
  const first = createBrowserStore();
  const second = createBrowserStore();
  const {id} = await first.create();
  const firstSaver = createDraftSaver(
    first,
    (await first.open(id))!,
    () => undefined,
    () => true
  );
  const states: SaveState[] = [];
  const secondSaver = createDraftSaver(
    second,
    (await second.open(id))!,
    state => states.push(state),
    () => true
  );
  firstSaver.edit(() => 'first');
  firstSaver.leave();
  await waitForSaved(first, id, 'first');
  const save = vi.spyOn(second, 'save');
  secondSaver.edit(() => 'second');
  secondSaver.leave();
  await vi.waitFor(() => expect(states.at(-1)?.kind).toBe('conflict'));

  await Promise.all([secondSaver.keepMine(), secondSaver.keepMine()]);

  expect(save).toHaveBeenCalledTimes(2);
});

test('reopening the same store and leaving keeps its newly edited journal while the save is unfinished', async () => {
  const page = createClosedPageStore();
  const {id} = await page.create();
  const original = (await page.open(id))!;
  page.journal(id, 'before reopening', original.version);
  const opening = (await page.open(id))!;
  const pending: NotebookStore = {...page, save: () => new Promise(() => undefined)};
  const saver = createDraftSaver(
    pending,
    opening,
    () => undefined,
    () => true
  );
  saver.edit(() => 'after reopening');
  saver.leave();
  saver.discard();

  expect(await createBrowserStore().open(id)).toMatchObject({
    text: 'after reopening',
    savedText: original.savedText,
    conflict: undefined
  });
});

test('repeated leaves retain every distinct adopted recovery alternative', async () => {
  const first = createClosedPageStore();
  const second = createClosedPageStore();
  const {id} = await first.create();
  const {version} = (await first.open(id))!;
  first.journal(id, 'first alternative', version);
  second.journal(id, 'second alternative', version);
  const page = createClosedPageStore();
  const opening = (await page.open(id))!;
  const saver = createDraftSaver(
    page,
    opening,
    () => undefined,
    () => true
  );
  saver.edit(() => 'new edit');
  saver.leave();
  saver.edit(() => 'newer edit');
  saver.leave();
  saver.discard();

  page.dropJournal(id);
  expect(await page.open(id)).toMatchObject({
    conflict: expect.any(String),
    journals: [expect.any(String), expect.any(String)]
  });
  first.dropJournal(id);
  expect(await page.open(id)).toMatchObject({text: 'second alternative', conflict: undefined});
});

test('a failed journal handoff preserves the adopted recovery when the save cannot finish', async () => {
  const closed = createClosedPageStore();
  const {id} = await closed.create();
  const {version} = (await closed.open(id))!;
  closed.journal(id, 'recoverable edit', version);
  const page = createClosedPageStore();
  const opening = (await page.open(id))!;
  const pending: NotebookStore = {...page, save: () => new Promise(() => undefined)};
  const saver = createDraftSaver(
    pending,
    opening,
    () => undefined,
    () => true
  );
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  try {
    saver.edit(() => 'edit that could not be journaled');
    saver.leave();
  } finally {
    saver.discard();
    setItem.mockRestore();
  }

  expect(await createBrowserStore().open(id)).toMatchObject({text: 'recoverable edit', conflict: undefined});
});

test('Keep mine resolves every journal its opening listed', async () => {
  const first = createClosedPageStore();
  const {id} = await first.create();
  const {version} = (await first.open(id))!;
  first.journal(id, 'first', version);
  createClosedPageStore().journal(id, 'second', version);
  const page = createBrowserStore();
  const opening = (await page.open(id))!;

  await createDraftSaver(
    page,
    opening,
    () => undefined,
    () => true
  ).keepMine();

  expect(opening.journals).toHaveLength(2);
  expect(await createBrowserStore().open(id)).toMatchObject({conflict: undefined, journals: []});
});

test('journals of one text over one version count as one, with no conflict', async () => {
  const first = createClosedPageStore();
  const {id} = await first.create();
  const {version} = (await first.open(id))!;
  first.journal(id, 'same', version);
  createClosedPageStore().journal(id, 'same', version);

  expect(await createBrowserStore().open(id)).toMatchObject({
    text: 'same',
    conflict: undefined,
    journals: [expect.any(String)]
  });
});

test("a live page's journal is never taken or dropped by another page", async () => {
  const live = createBrowserStore();
  const {id} = await live.create();
  live.journal(id, 'live edits', (await live.open(id))!.version);

  const other = createBrowserStore();
  const opening = await other.open(id);
  other.dropJournal(id);

  expect(opening).toMatchObject({text: opening?.savedText, journals: []});
  expect(Object.keys(localStorage).filter(key => key.includes(id))).toHaveLength(1);
});

test("a closed page's save landing after a reload adopted its journal is no conflict", async () => {
  const closed = createClosedPageStore();
  const {id} = await closed.create();
  const opened = (await closed.open(id))!;
  closed.journal(id, 'typed before the reload', opened.version);
  const reloaded = createBrowserStore();
  const adopted = (await reloaded.open(id))!;
  await closed.save(id, 'typed before the reload', opened.version);
  const states: SaveState[] = [];

  createDraftSaver(
    reloaded,
    adopted,
    state => states.push(state),
    () => true
  ).start();

  await vi.waitFor(() => expect(states.at(-1)).toEqual({kind: 'saved'}));
});

test('two followers that each install a version and save the same new pin over it converge on one save', async () => {
  const agent = createBrowserStore();
  const {id} = await agent.create();
  const opened = (await agent.open(id))!;
  const notebook = readNotebookFile(opened.text).notebook!;
  const installed = writeNotebookFile({...notebook, title: 'Installed'});
  const answer = await agent.save(id, installed, opened.version);
  if (answer.kind !== 'saved') {
    throw new Error("The agent's save must land.");
  }
  const pinned = writeNotebookFile({
    ...readNotebookFile(installed).notebook!,
    lock: {...notebook.lock, packages: {pypi: {numpy: {version: '2.2.0', sha256: undefined}}}}
  });
  const followers = [createBrowserStore(), createBrowserStore()].map(store => {
    const states: SaveState[] = [];
    const save = vi.spyOn(store, 'save');
    const saver = createDraftSaver(
      store,
      opened,
      state => states.push(state),
      () => true
    );
    saver.markInstalled(answer.version, installed);
    return {saver, save, states};
  });

  for (const {saver} of followers) {
    saver.edit(() => pinned);
    await saver.save();
  }

  const kept = (await agent.readSaved(id))!;
  expect(kept.savedText).toBe(pinned);
  for (const {saver, save, states} of followers) {
    expect(save).toHaveBeenCalledExactlyOnceWith(id, pinned, answer.version);
    expect(states.at(-1)).toEqual({kind: 'saved'});
    expect(saver.checkIsSettled()).toBe(true);
    expect(saver.readVersion()).toBe(kept.version);
  }
});

test("a save into full storage says the browser's storage is full, never the browser's own words", async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException(
      'Encountered full disk while opening backing store for indexedDB.open.',
      'QuotaExceededError'
    );
  });
  try {
    await expect(store.save(id, `${opened!.text}\n`, opened!.version)).rejects.toThrow(
      "This browser's storage is full."
    );
  } finally {
    put.mockRestore();
    await store.remove(id);
  }
});

test('a browser that throws as it opens storage, as a private window may, says it refuses to keep notebooks', async () => {
  const opening = vi.spyOn(IDBFactory.prototype, 'open').mockImplementation(() => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  });
  try {
    await expect(createBrowserStore().list()).rejects.toThrow(
      'This browser refuses to keep notebooks, as a private window may.'
    );
  } finally {
    opening.mockRestore();
  }
});

test('a browser whose IndexedDB getter throws says it refuses storage', async () => {
  const getter = vi.spyOn(window, 'indexedDB', 'get').mockImplementation(() => {
    throw new DOMException('Storage is unavailable', 'SecurityError');
  });
  try {
    await expect(createBrowserStore().list()).rejects.toThrow(
      'This browser refuses to keep notebooks, as a private window may.'
    );
  } finally {
    getter.mockRestore();
  }
});

test('an IndexedDB open request error says storage was refused', async () => {
  const opening = new EventTarget() as IDBOpenDBRequest;
  Object.defineProperty(opening, 'error', {value: new DOMException('Denied', 'SecurityError')});
  const open = vi.spyOn(IDBFactory.prototype, 'open').mockImplementation(() => {
    queueMicrotask(() => opening.dispatchEvent(new Event('error')));
    return opening;
  });
  try {
    await expect(createBrowserStore().list()).rejects.toThrow(
      'This browser refused to open its notebook storage:'
    );
  } finally {
    open.mockRestore();
  }
});

test('a transaction refusal leaves the saved draft untouched', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const saved = (await store.readSaved(id))!;
  const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
    throw new DOMException('Transaction refused', 'InvalidStateError');
  });
  await expect(store.save(id, 'replacement', saved.version)).rejects.toThrow('Transaction refused');
  transaction.mockRestore();
  expect(await store.readSaved(id)).toEqual(saved);
});

test('an IndexedDB request error leaves the saved draft untouched', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const saved = (await store.readSaved(id))!;
  const pending = new EventTarget() as IDBRequest<IDBValidKey>;
  Object.defineProperty(pending, 'error', {value: new DOMException('Write refused', 'UnknownError')});
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    queueMicrotask(() => pending.dispatchEvent(new Event('error')));
    return pending;
  });
  await expect(store.save(id, 'replacement', saved.version)).rejects.toThrow('Write refused');
  put.mockRestore();
  expect(await store.readSaved(id)).toEqual(saved);
});

test('a browser with no IndexedDB says it refuses to keep notebooks', async () => {
  vi.stubGlobal('indexedDB', undefined);
  try {
    await expect(createBrowserStore().create()).rejects.toThrow(
      'This browser refuses to keep notebooks, as a private window may.'
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a corrupt draft is reported on open without hiding healthy drafts or replacing its source', async () => {
  const store = createBrowserStore();
  const healthy = await store.create();
  const id = 'ghijklmnopqrstuv';
  const damaged = {id, text: '---\ntyperion: 1\n---\n', title: '', editedAt: 'yesterday', version: 1};
  await rawPut(damaged);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    await expect(createBrowserStore().open(id)).rejects.toThrow(
      "A draft this browser kept can't be read: its editedAt isn't what this version of Typerion writes."
    );
    expect((await store.list()).map(draft => draft.id)).toEqual([healthy.id]);
    expect(await rawGet(id)).toEqual(damaged);
    expect((await store.open(healthy.id))?.id).toBe(healthy.id);
  } finally {
    await createBrowserStore().remove(id);
  }
});

test.each(['{not json', '{"text":3}', 'null'])(
  'a corrupt journal leaves saved text and other recovery journals available: %s',
  async value => {
    const store = createBrowserStore();
    const {id} = await store.create();
    const saved = (await store.readSaved(id))!;
    const corrupt = `typerion:draft-journal:${id}:corrupt`;
    const valid = `typerion:draft-journal:${id}:abandoned`;
    localStorage.setItem(corrupt, value);
    expect((await store.open(id))?.text).toBe(saved.text);
    localStorage.setItem(valid, JSON.stringify({text: 'recoverable', over: saved.version, at: Date.now()}));
    const opening = await createBrowserStore().open(id);
    expect(opening).toMatchObject({text: 'recoverable', savedText: saved.text, journals: [valid]});
    expect(localStorage.getItem(corrupt)).toBe(value);
    expect(localStorage.getItem(valid)).not.toBeNull();
  }
);

test('local storage read and removal refusals do not prevent IndexedDB saves', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Read refused', 'SecurityError');
  });
  const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Remove refused', 'SecurityError');
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  expect(store.readKeptList()).toEqual([]);
  store.dropJournal(id);
  await expect(store.save(id, 'kept in IndexedDB', version)).resolves.toMatchObject({kind: 'saved'});
  getItem.mockRestore();
  removeItem.mockRestore();
  expect((await store.readSaved(id))?.text).toBe('kept in IndexedDB');
});

test('an enumeration refusal falls back to the saved draft without removing journals', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  const saved = (await store.readSaved(id))!;
  const key = `typerion:draft-journal:${id}:abandoned`;
  const value = JSON.stringify({text: 'private work', over: version, at: Date.now()});
  localStorage.setItem(key, value);
  const enumeration = vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
    throw new DOMException('Enumeration refused', 'SecurityError');
  });
  expect((await store.open(id))?.text).toBe(saved.text);
  enumeration.mockRestore();
  expect(localStorage.getItem(key)).toBe(value);
  expect((await createBrowserStore().open(id))?.text).toBe('private work');
});

/*
 * Helpers.
 */

/** @sideEffect Fills the native storage quota, including the remainder smaller than one chunk. */
function fillRecoveryStorage(): void {
  let characters = QUOTA_CHUNK_CHARACTERS;
  let index = 0;
  while (characters > 0) {
    const value = 'q'.repeat(characters);
    try {
      while (true) {
        localStorage.setItem(`${QUOTA_KEY_PREFIX}${index}`, value);
        index += 1;
      }
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'QuotaExceededError') {
        throw error;
      }
    }
    characters = Math.floor(characters / 2);
  }
}

/** The notebook's id as an open or a list finds it, the store's first meeting with it after a crash. */
async function findKept(
  store: NotebookStore,
  id: string,
  meeting: 'open' | 'list'
): Promise<string | undefined> {
  if (meeting === 'open') {
    return (await store.open(id))?.id;
  }
  return (await store.list()).find(row => row.id === id)?.id;
}

/**
 * Fails a removal at its delete, as a tab that dies there does.
 * @sideEffect Mocks `IDBObjectStore.prototype.delete` once.
 */
async function crashRemoval(store: NotebookStore, id: string): Promise<void> {
  vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(() => {
    throw new DOMException('The tab went away', 'AbortError');
  });
  await expect(store.remove(id)).rejects.toThrow('The tab went away');
}

/**
 * Makes the marker's write fail, as a full store or one that refuses writes does.
 * @sideEffect Fills the storage quota, or mocks `Storage.prototype.setItem`.
 */
function refuseMarker(id: string, refusal: 'full' | 'refused'): void {
  if (refusal === 'full') {
    fillRecoveryStorage();
    return;
  }
  const setItem = localStorage.setItem.bind(localStorage);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation((name, value) => {
    if (name === `typerion:draft-retired:${id}`) {
      throw new DOMException('Storage is unavailable', 'SecurityError');
    }
    setItem(name, value);
  });
}

/** @sideEffect Removes only this test's quota fill. */
function clearQuotaFill(): void {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(QUOTA_KEY_PREFIX)) {
      localStorage.removeItem(key);
    }
  }
}

/** Waits until the draft's saved text is `text`. */
async function waitForSaved(store: NotebookStore, id: string, text: string): Promise<void> {
  await vi.waitFor(async () => expect((await store.open(id))?.savedText).toBe(text));
}

/**
 * The database an earlier Typerion left: version 2, with a drafts store in another shape and a store
 * this one never had.
 * @sideEffect Deletes this test browser's notebook database and writes the earlier one.
 */
async function replaceWithEarlierDatabase(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const deleting = indexedDB.deleteDatabase('typerion');
    deleting.addEventListener('success', () => resolve());
    deleting.addEventListener('error', () => reject(deleting.error));
  });
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open('typerion', 2);
    opening.addEventListener('upgradeneeded', () => {
      opening.result.createObjectStore('drafts', {keyPath: 'key'}).put({key: 'earlier', cells: []});
      opening.result.createObjectStore('opened-notebooks', {keyPath: 'key'});
    });
    opening.addEventListener('success', () => resolve(opening.result));
    opening.addEventListener('error', () => reject(opening.error));
  });
  database.close();
}

async function listStoreNames(): Promise<readonly string[]> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open('typerion');
    opening.addEventListener('success', () => resolve(opening.result));
    opening.addEventListener('error', () => reject(opening.error));
  });
  const names = [...database.objectStoreNames];
  database.close();
  return names;
}

/** @sideEffect Writes a record straight into the drafts' IndexedDB, as other code might have. */
async function rawPut(record: object): Promise<void> {
  await createBrowserStore().list();
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open('typerion');
    opening.addEventListener('success', () => resolve(opening.result));
    opening.addEventListener('error', () => reject(opening.error));
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction('drafts', 'readwrite');
    transaction.objectStore('drafts').put(record);
    transaction.addEventListener('complete', () => resolve());
    transaction.addEventListener('error', () => reject(transaction.error));
  });
  database.close();
}

/** @sideEffect Reads a raw IndexedDB row without the store's validation. */
/**
 * Holds a readwrite transaction on the drafts open, as another tab's long one does, until released.
 * @sideEffect Opens IndexedDB and keeps asking it for a key.
 */
async function holdDraftStore(): Promise<() => Promise<void>> {
  const opened = createDeferred<IDBDatabase>();
  const opening = indexedDB.open('typerion');
  opening.addEventListener('success', () => opened.resolve(opening.result));
  opening.addEventListener('error', () => opened.reject(opening.error));
  const database = await opened.promise;
  const transaction = database.transaction('drafts', 'readwrite');
  const committed = createDeferred<void>();
  transaction.addEventListener('complete', () => committed.resolve());
  const started = createDeferred<void>();
  const hold = {isHeld: true};
  const ask = (): void => {
    transaction
      .objectStore('drafts')
      .getKey('')
      .addEventListener('success', () => {
        started.resolve();
        if (hold.isHeld) {
          ask();
        }
      });
  };
  ask();
  await started.promise;
  return async () => {
    if (!hold.isHeld) {
      return;
    }
    hold.isHeld = false;
    await committed.promise;
    database.close();
  };
}

/** Waits on real frames for the store to set a timer, which it does once IndexedDB has opened. */
async function waitForTimer(): Promise<void> {
  for (let frame = 0; frame < BOUND_WAIT_FRAMES; frame += 1) {
    if (vi.getTimerCount() > 0) {
      return;
    }
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
  throw new Error('The store never bounded its wait for storage.');
}

async function rawGet(id: string): Promise<unknown> {
  const opened = createDeferred<IDBDatabase>();
  const opening = indexedDB.open('typerion');
  opening.addEventListener('success', () => opened.resolve(opening.result));
  opening.addEventListener('error', () => opened.reject(opening.error));
  const database = await opened.promise;
  try {
    const result = createDeferred<unknown>();
    const request = database.transaction('drafts', 'readonly').objectStore('drafts').get(id);
    request.addEventListener('success', () => result.resolve(request.result));
    request.addEventListener('error', () => result.reject(request.error));
    return await result.promise;
  } finally {
    database.close();
  }
}

function computeTitled(title: string): Notebook {
  return readNotebookFile(`---\ntyperion: 1\ntitle: ${title}\nsummary: ''\n---\n\nBody.\n`).notebook!;
}
