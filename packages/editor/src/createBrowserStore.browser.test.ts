import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import {afterEach, beforeEach, expect, onTestFinished, test, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {readVersionValue, resetBrowserStore} from '#/browserStore.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {createDraftReplacement} from '#/draftReplacement.ts';
import {createDraftSaver} from '#/draftSaver.ts';
import type {SaveState} from '#/draftSaver.ts';
import {StoreRefusal} from '#/storeRefusal.ts';
import {AUTOMATIC_VERSION_INTERVAL_MS} from '#/versionCapture.ts';
import {MAX_NOTEBOOK_VERSIONS} from '#/versionThinning.ts';
import {computeNotebookHistoryDigest} from '#/versionTransfer.ts';

/*
 * Constants.
 */

const ORIGINAL = notebookText('Original');
const EDITED = notebookText('Edited');

/*
 * Tests.
 */

beforeEach(resetBrowserStore);
afterEach(() => vi.restoreAllMocks());

test('a real version-1 database upgrades without rewriting or losing its drafts', async () => {
  await nativeRequest(indexedDB.deleteDatabase('typerion'));
  const opening = indexedDB.open('typerion', 1);
  opening.addEventListener('upgradeneeded', () =>
    opening.result.createObjectStore('drafts', {keyPath: 'id'})
  );
  const database = await nativeRequest(opening);
  const id = 'abcdefghijklmnop';
  const transaction = database.transaction('drafts', 'readwrite');
  const committed = waitForCommit(transaction);
  transaction.objectStore('drafts').add({id, text: ORIGINAL, title: 'Original', editedAt: 123, version: 7});
  await committed;
  database.close();

  const store = createBrowserStore();
  expect(await store.readSaved(id)).toMatchObject({text: ORIGINAL, savedText: ORIGINAL, version: '7'});
  expect(await readVersionValue(store.versions!.list(id))).toEqual([]);
  expect(await store.save(id, EDITED, '7')).toEqual({kind: 'saved', version: '8'});
  expect(await readVersionValue(store.versions!.read(id, '1'))).toBe(ORIGINAL);
  const upgraded = await nativeRequest(indexedDB.open('typerion'));
  expect(upgraded.version).toBe(2);
  expect(Array.from(upgraded.objectStoreNames)).toEqual(['drafts', 'versions']);
  upgraded.close();
});

test('export preserves legacy metadata and every source in admission order with a verifiable digest', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  await store.save(id, EDITED, version);
  await store.versions!.capture(id, notebookText('Held edits'), '2', {reason: 'conflict', origin: 'opaque'});
  const database = await nativeRequest(indexedDB.open('typerion'));
  const transaction = database.transaction('versions', 'readwrite');
  const committed = waitForCommit(transaction);
  transaction
    .objectStore('versions')
    .put({id: '1', capturedAt: 123, reason: 'automatic'}, [id, 'metadata', 1]);
  await committed;
  database.close();
  store.journal(id, 'Unsaved journal', '2');
  const bundle = (await readVersionValue(store.versions!.export!(id)))!;
  expect(bundle).toMatchObject({notebookId: id, version: '2', text: EDITED});
  expect(bundle.versions).toEqual([
    {version: {id: '1', capturedAt: 123, reason: 'automatic'}, text: ORIGINAL},
    {
      version: expect.objectContaining({id: '2', reason: 'conflict', origin: 'opaque'}),
      text: notebookText('Held edits')
    }
  ]);
  expect(bundle.digest).toBe(await computeNotebookHistoryDigest(bundle));
  expect((await readVersionValue(store.versions!.export!(id)))!.digest).toBe(bundle.digest);
  expect(Object.values(localStorage).some(value => value.includes('Unsaved journal'))).toBe(true);
});

test('an export holds one snapshot while a competing save waits for its source reads', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  await store.save(id, EDITED, version);
  const state: {saving: Promise<unknown> | undefined} = {saving: undefined};
  const getAll = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'getAll')!
    .value as IDBObjectStore['getAll'];
  const spy = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (
    this: IDBObjectStore,
    query,
    count
  ) {
    const pending = getAll.call(this, query, count);
    if (this.name === 'versions') {
      spy.mockRestore();
      pending.addEventListener('success', () => {
        state.saving = store.save(id, notebookText('Concurrent'), '2', {reason: 'other-writer'});
      });
    }
    return pending;
  });
  const bundle = (await readVersionValue(store.versions!.export!(id)))!;
  expect(bundle.text).toBe(EDITED);
  expect(bundle.version).toBe('2');
  expect(bundle.versions.map(entry => entry.text)).toEqual([ORIGINAL]);
  await state.saving;
  expect((await store.readSaved(id))!.version).toBe('3');
  expect(await store.remove(id, {over: bundle.version, historyOver: bundle.historyToken})).toEqual({
    kind: 'changed',
    version: '3'
  });
  expect((await readVersionValue(store.versions!.list(id))).map(entry => entry.id)).toEqual(['1', '2']);
});

test('a history-only arrival blocks removal without retiring the notebook or dropping journals', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  const bundle = (await readVersionValue(store.versions!.export!(id)))!;
  store.journal(id, 'Unsaved journal', version);
  await store.versions!.capture(id, EDITED, version, {reason: 'conflict'});
  expect(await store.remove(id, {over: version, historyOver: bundle.historyToken})).toEqual({
    kind: 'changed',
    version
  });
  expect((await store.readSaved(id))!.text).toBe(ORIGINAL);
  expect(await readVersionValue(store.versions!.read(id, '1'))).toBe(EDITED);
  expect(localStorage.getItem(`typerion:draft-retired:${id}`)).toBeNull();
  expect(Object.values(localStorage).some(value => value.includes('Unsaved journal'))).toBe(true);
  const current = (await readVersionValue(store.versions!.export!(id)))!;
  expect(current.historyToken).not.toBe(bundle.historyToken);
  expect(await store.remove(id, {over: current.version, historyOver: current.historyToken})).toEqual({
    kind: 'removed'
  });
  expect(await store.readSaved(id)).toBeUndefined();
  expect(await readVersionValue(store.versions!.list(id))).toEqual([]);
  expect(await readVersionValue(store.versions!.export!(id))).toBeUndefined();
});

test('a missing retained source refuses export rather than approving an incomplete move', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  await store.save(id, EDITED, version);
  const database = await nativeRequest(indexedDB.open('typerion'));
  const transaction = database.transaction('versions', 'readwrite');
  const committed = waitForCommit(transaction);
  transaction.objectStore('versions').delete([id, 'source', 1]);
  await committed;
  database.close();
  expect(await store.versions!.export!(id)).toEqual({
    kind: 'refused',
    message: 'A notebook version has no source. The notebook was not exported.'
  });
  expect((await store.readSaved(id))!.text).toBe(EDITED);
  expect((await readVersionValue(store.versions!.list(id))).map(entry => entry.id)).toEqual(['1']);
});

test('a future 2 to 3 open runs no earlier schema step and preserves drafts and versions', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  await store.save(id, EDITED, version);
  const open = indexedDB.open.bind(indexedDB);
  vi.spyOn(indexedDB, 'open').mockImplementation((name, requested) =>
    open(name, requested === 2 ? 3 : requested)
  );
  onTestFinished(async () => {
    vi.restoreAllMocks();
    await nativeRequest(indexedDB.deleteDatabase('typerion'));
  });
  expect((await store.readSaved(id))?.text).toBe(EDITED);
  expect(await readVersionValue(store.versions!.read(id, '1'))).toBe(ORIGINAL);
});

test('a live old connection closes for another connection upgrade and reports storage refusal', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const upgraded = createDeferred<IDBDatabase>();
  const transact = Object.getOwnPropertyDescriptor(IDBDatabase.prototype, 'transaction')!
    .value as IDBDatabase['transaction'];
  const transactionSpy = vi.spyOn(IDBDatabase.prototype, 'transaction');
  transactionSpy.mockImplementationOnce(function (this: IDBDatabase, names, mode, options) {
    transactionSpy.mockRestore();
    const transaction = transact.call(this, names, mode, options);
    const state = {hasMoved: false};
    this.addEventListener('versionchange', () => {
      state.hasMoved = true;
    });
    const keepAlive = (): void => {
      if (!state.hasMoved) {
        transaction.objectStore('drafts').getKey('').addEventListener('success', keepAlive);
      }
    };
    keepAlive();
    nativeRequest(indexedDB.open('typerion', 3)).then(upgraded.resolve, upgraded.reject);
    return transaction;
  });
  const reading = store.readSaved(id);
  await expect(reading).rejects.toEqual(
    new StoreRefusal('This browser refuses to keep notebooks, as a private window may.')
  );
  const database = await upgraded.promise;
  database.close();
  await nativeRequest(indexedDB.deleteDatabase('typerion'));
});

test('an older build refuses a newer database through the save failure state and journals its edits', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opening = (await store.open(id))!;
  const state: {latest: SaveState | undefined} = {latest: undefined};
  const saver = createDraftSaver(
    store,
    opening,
    next => {
      state.latest = next;
    },
    () => true
  );
  onTestFinished(() => saver.discard());
  const open = indexedDB.open.bind(indexedDB);
  const otherConnection = await nativeRequest(open('typerion', 2));
  vi.spyOn(indexedDB, 'open').mockImplementation(name => open(name, 1));
  saver.edit(() => EDITED);
  await expect(saver.save()).rejects.toThrow('This browser refuses to keep notebooks');
  expect(state.latest).toEqual({
    kind: 'failed',
    message: 'This browser refuses to keep notebooks, as a private window may.',
    retry: 'later'
  });
  saver.leave();
  await saver.suspend();
  expect(Object.values(localStorage).some(value => value.includes('Edited'))).toBe(true);
  otherConnection.close();
});

test('committed capture writes two history records and one draft, while frequent saves write only the draft', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  const counts = {draft: 0, history: 0};
  const add = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'add')!
    .value as IDBObjectStore['add'];
  const put = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'put')!
    .value as IDBObjectStore['put'];
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, value, key) {
    const pending = add.call(this, value, key);
    pending.addEventListener('success', () => {
      if (this.name === 'versions') {
        counts.history += 1;
      }
    });
    return pending;
  });
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    const pending = put.call(this, value, key);
    pending.addEventListener('success', () => {
      if (this.name === 'drafts') {
        counts.draft += 1;
      }
    });
    return pending;
  });
  const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
  await store.save(id, ORIGINAL, version);
  expect(counts).toEqual({draft: 1, history: 2});
  await store.save(id, EDITED, '2');
  expect(counts).toEqual({draft: 2, history: 2});
  now.mockReturnValue(1_000 + AUTOMATIC_VERSION_INTERVAL_MS);
  await store.save(id, notebookText('Later'), '3');
  expect(counts).toEqual({draft: 3, history: 4});
});

test('listing reads only metadata records and loads source only on demand', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  await store.save(id, EDITED, version);
  for (let index = 1; index < MAX_NOTEBOOK_VERSIONS; index += 1) {
    await store.versions!.capture(id, notebookText(String(index)), '2', {reason: 'other-writer'});
  }
  const counts = {metadataReads: 0, metadata: 0, source: 0};
  const get = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'get')!
    .value as IDBObjectStore['get'];
  const getAll = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'getAll')!
    .value as IDBObjectStore['getAll'];
  vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
    const pending = get.call(this, key);
    pending.addEventListener('success', () => {
      if (this.name === 'versions' && Array.isArray(key) && key[1] === 'source') {
        counts.source += 1;
      }
    });
    return pending;
  });
  vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (
    this: IDBObjectStore,
    query,
    count
  ) {
    const pending = getAll.call(this, query, count);
    pending.addEventListener('success', () => {
      if (this.name === 'versions') {
        counts.metadataReads += 1;
        for (const row of pending.result) {
          if ('text' in row) {
            counts.source += 1;
          } else {
            counts.metadata += 1;
          }
        }
      }
    });
    return pending;
  });
  const rows = await readVersionValue(store.versions!.list(id));
  expect(counts).toEqual({metadataReads: 1, metadata: MAX_NOTEBOOK_VERSIONS, source: 0});
  expect(await readVersionValue(store.versions!.read(id, rows[0].id))).toBe(ORIGINAL);
  expect(counts).toEqual({metadataReads: 1, metadata: MAX_NOTEBOOK_VERSIONS, source: 1});
});

test('identical source preserves the saved token and adds no consecutive history entry', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  await store.save(id, EDITED, version);
  expect(await store.save(id, EDITED, version)).toEqual({kind: 'saved', version: '2'});
  expect(await store.versions!.capture(id, ORIGINAL, '2', {reason: 'conflict'})).toEqual({kind: 'captured'});
  expect((await store.readSaved(id))?.text).toBe(EDITED);
  expect((await readVersionValue(store.versions!.list(id))).map(row => row.id)).toEqual(['1']);
});

test('the cap thins metadata and source together, retaining admission order and the newest eight', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  for (const index of Array.from({length: 60}, (_, index) => index)) {
    await store.versions!.capture(id, notebookText(String(index)), version, {
      reason: 'other-writer',
      origin: 'opaque'
    });
  }
  const versions = await readVersionValue(store.versions!.list(id));
  expect(versions.length).toBeLessThanOrEqual(MAX_NOTEBOOK_VERSIONS);
  expect(versions[0].id).toBe('1');
  expect(versions.slice(-8).map(row => row.id)).toEqual(['53', '54', '55', '56', '57', '58', '59', '60']);
  expect(await readVersionValue(store.versions!.read(id, '2'))).toBeUndefined();
  expect(await readVersionValue(store.versions!.read(id, '60'))).toBe(notebookText('59'));
  const database = await nativeRequest(indexedDB.open('typerion'));
  expect(await nativeRequest(database.transaction('versions').objectStore('versions').count())).toBe(
    versions.length * 2
  );
  database.close();
});

test('reverting twice copies forward and returns to the original current source and title', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  await store.save(id, EDITED, version);
  await store.save(id, notebookText('Current'), '2');
  expect(await store.versions!.revert(id, '1', '3')).toEqual({kind: 'saved', version: '4'});
  expect((await store.readSaved(id))?.text).toBe(ORIGINAL);
  expect((await store.list())[0].title).toBe('Original');
  const versions = await readVersionValue(store.versions!.list(id));
  expect(versions.map(row => row.reason)).toEqual(['automatic', 'before-revert', 'revert']);
  expect(versions.at(-1)?.revertedFrom).toBe('1');
  expect(await store.versions!.revert(id, '2', '4')).toEqual({kind: 'saved', version: '5'});
  expect((await store.readSaved(id))?.text).toBe(notebookText('Current'));
  expect((await store.list())[0].title).toBe('Current');
  expect(
    await Promise.all(
      (await readVersionValue(store.versions!.list(id))).map(row =>
        readVersionValue(store.versions!.read(id, row.id))
      )
    )
  ).toEqual([ORIGINAL, notebookText('Current'), ORIGINAL, notebookText('Current')]);
});

test('stale revert and capture do not change source or history', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.save(id, ORIGINAL, version);
  const before = await readVersionValue(store.versions!.list(id));
  expect(await store.versions!.revert(id, '1', version)).toEqual({kind: 'conflict', current: '2'});
  expect(await store.versions!.capture(id, EDITED, version, {reason: 'conflict'})).toEqual({
    kind: 'conflict',
    current: '2'
  });
  expect(await readVersionValue(store.versions!.list(id))).toEqual(before);
  expect((await store.readSaved(id))?.text).toBe(ORIGINAL);
});

test('deleting the notebook removes all versions in the same atomic operation', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.save(id, ORIGINAL, version);
  const predecessor = await readVersionValue(store.versions!.read(id, '1'));
  const remove = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'delete')!
    .value as IDBObjectStore['delete'];
  vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, key) {
    if (this.name === 'versions') {
      throw new DOMException('Version deletion refused', 'AbortError');
    }
    return remove.call(this, key);
  });
  await expect(store.remove(id)).rejects.toThrow('Version deletion refused');
  expect((await store.readSaved(id))?.text).toBe(ORIGINAL);
  expect(await readVersionValue(store.versions!.read(id, '1'))).toBe(predecessor);
  vi.restoreAllMocks();
  await store.remove(id);
  expect(await store.readSaved(id)).toBeUndefined();
  expect(await readVersionValue(store.versions!.list(id))).toEqual([]);
  expect(await readVersionValue(store.versions!.read(id, '1'))).toBeUndefined();
});

test('two tab stores admit one competing save and capture only the accepted source', async () => {
  const first = createBrowserStore();
  const second = createBrowserStore();
  const {id, version} = await first.create();
  const predecessor = (await first.readSaved(id))!.savedText;
  const answers = await Promise.all([first.save(id, ORIGINAL, version), second.save(id, EDITED, version)]);
  expect(answers.filter(answer => answer.kind === 'saved')).toHaveLength(1);
  expect(answers.filter(answer => answer.kind === 'conflict')).toHaveLength(1);
  expect(await readVersionValue(first.versions!.read(id, '1'))).toBe(predecessor);
  expect((await readVersionValue(second.versions!.list(id))).map(row => row.id)).toEqual(['1']);
});

test.each(['synchronous', 'request-abort'] as const)(
  'a %s quota refusal reports failed capture while saving the draft',
  async mode => {
    const store = createBrowserStore();
    const {id, version} = await store.create();
    const add = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'add')!
      .value as IDBObjectStore['add'];
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name !== 'versions') {
        return add.call(this, value, key);
      }
      if (mode === 'synchronous') {
        throw new DOMException('Quota refused the version', 'QuotaExceededError');
      }
      const pending = add.call(this, value, key);
      pending.addEventListener('success', () => this.transaction.abort());
      return pending;
    });
    expect(await store.save(id, ORIGINAL, version)).toMatchObject({
      kind: 'saved',
      version: '2',
      versionCaptureError: expect.any(String)
    });
    expect((await store.readSaved(id))?.text).toBe(ORIGINAL);
    expect(await readVersionValue(store.versions!.list(id))).toEqual([]);
  }
);

test('quota refusal during revert leaves both the current draft and retained versions intact', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.save(id, ORIGINAL, version);
  await store.save(id, EDITED, '2');
  const before = await readVersionValue(store.versions!.list(id));
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
    throw new DOMException('Quota refused the version', 'QuotaExceededError');
  });
  expect(await store.versions!.revert(id, '1', '3')).toEqual({
    kind: 'refused',
    message: "This browser's storage is full."
  });
  expect((await store.readSaved(id))?.text).toBe(EDITED);
  expect(await readVersionValue(store.versions!.list(id))).toEqual(before);
});

test('Keep mine preserves the authoritative loser, and Take theirs preserves unsaved page source', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opening = (await store.open(id))!;
  await store.save(id, ORIGINAL, opening.version);
  const other = notebookText('Other tab');
  await store.save(id, other, '2');
  const saver = createDraftSaver(
    store,
    opening,
    () => undefined,
    () => true
  );
  saver.edit(() => EDITED);
  await expect(saver.save()).rejects.toThrow('changed elsewhere');
  await saver.keepMine();
  expect((await store.readSaved(id))?.text).toBe(EDITED);
  expect(await readVersionValue(store.versions!.read(id, '1'))).toBe(opening.savedText);
  expect(await readVersionValue(store.versions!.read(id, '2'))).toBe(other);
  expect((await readVersionValue(store.versions!.list(id))).at(-1)?.reason).toBe('conflict');
  const unsaved = notebookText('Unsaved');
  saver.edit(() => unsaved);
  const installed = {text: ''};
  const replace = createDraftReplacement({
    saver,
    store,
    opening,
    checkIsCurrent: () => true,
    install: next => {
      installed.text = next.text;
    }
  });
  await replace(async () => ({version: (await store.readSaved(id))!.version}));
  const versions = await readVersionValue(store.versions!.list(id));
  expect(await readVersionValue(store.versions!.read(id, versions.at(-1)!.id))).toBe(unsaved);
  expect(versions.at(-1)?.reason).toBe('conflict');
  expect(installed.text).toBe(EDITED);
});

test('a failed replacement capture keeps the page source and recovery journal without installing', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opening = (await store.open(id))!;
  const saver = createDraftSaver(
    store,
    opening,
    () => undefined,
    () => true
  );
  saver.edit(() => EDITED);
  store.journal(id, EDITED, opening.version);
  const installed = {text: ''};
  const replace = createDraftReplacement({
    saver,
    store,
    opening,
    checkIsCurrent: () => true,
    install: next => {
      installed.text = next.text;
    }
  });
  const capture = vi
    .spyOn(store.versions!, 'capture')
    .mockResolvedValue({kind: 'refused', message: 'Capture refused.'});
  await expect(replace(async () => ({version: opening.version}))).rejects.toThrow('Capture refused.');
  expect(saver.readText()).toBe(EDITED);
  expect(saver.readLife()).toBe('live');
  expect(installed.text).toBe('');
  expect(Object.values(localStorage).some(value => value.includes('Edited'))).toBe(true);
  saver.discard();
  capture.mockRestore();
});

test('a backward injected clock allows another automatic predecessor capture', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  const now = vi.spyOn(Date, 'now').mockReturnValue(10_000);
  await store.save(id, EDITED, version);
  now.mockReturnValue(9_000);
  await store.save(id, notebookText('Later'), '2');
  const versions = await readVersionValue(store.versions!.list(id));
  expect(versions.map(entry => entry.capturedAt)).toEqual([10_000, 9_000]);
  expect(await readVersionValue(store.versions!.read(id, versions[1].id))).toBe(EDITED);
});

test('a writer without an open page captures the stored predecessor inside the automatic interval', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  vi.spyOn(Date, 'now').mockReturnValue(1_000);
  await store.save(id, EDITED, version);
  await createBrowserStore().save(id, notebookText('Other writer'), '2', {reason: 'other-writer'});
  const versions = await readVersionValue(store.versions!.list(id));
  expect(versions.map(entry => entry.reason)).toEqual(['automatic', 'other-writer']);
  expect(await readVersionValue(store.versions!.read(id, versions[1].id))).toBe(EDITED);
  expect((await store.readSaved(id))?.text).toBe(notebookText('Other writer'));
});

test('30 other-writer captures leave one own-work version and 24 others', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  const state = {version};
  for (let index = 0; index <= 30; index += 1) {
    const answer = await store.save(id, notebookText(String(index)), state.version, {reason: 'other-writer'});
    expect(answer.kind).toBe('saved');
    if (answer.kind === 'saved') {
      state.version = answer.version;
    }
  }
  const versions = await readVersionValue(store.versions!.list(id));
  expect(versions).toHaveLength(MAX_NOTEBOOK_VERSIONS);
  expect(versions.filter(entry => entry.isOwnWork).map(entry => entry.id)).toEqual(['1']);
  expect(await readVersionValue(store.versions!.read(id, '1'))).toBe(ORIGINAL);
  expect(versions.filter(entry => !entry.isOwnWork)).toHaveLength(24);
});

test('a revert at the cap preserves a non-oldest own-work pin and the restored head', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  await store.save(id, notebookText('External'), version, {reason: 'other-writer'});
  await store.save(id, EDITED, '2', {reason: 'conflict'});
  await store.save(id, notebookText('External again'), '3', {reason: 'other-writer'});
  const state = {version: '4'};
  for (let index = 0; index < 30; index += 1) {
    const answer = await store.save(id, notebookText(String(index)), state.version, {reason: 'other-writer'});
    if (answer.kind !== 'saved') {
      throw new Error('The competing save did not commit.');
    }
    state.version = answer.version;
  }
  const before = await readVersionValue(store.versions!.list(id));
  expect(before).toHaveLength(MAX_NOTEBOOK_VERSIONS);
  expect(before.filter(entry => entry.isOwnWork).map(entry => entry.id)).toEqual(['1', '3']);
  expect(await readVersionValue(store.versions!.read(id, '3'))).toBe(EDITED);
  expect(await store.versions!.revert(id, '1', state.version)).toMatchObject({kind: 'saved'});
  const after = await readVersionValue(store.versions!.list(id));
  expect(after).toHaveLength(MAX_NOTEBOOK_VERSIONS);
  expect(await readVersionValue(store.versions!.read(id, '3'))).toBe(EDITED);
  expect(after.slice(-2).map(entry => [entry.reason, entry.isOwnWork])).toEqual([
    ['before-revert', false],
    ['revert', false]
  ]);
  expect(await readVersionValue(store.versions!.read(id, after.at(-1)!.id))).toBe(ORIGINAL);
  expect((await store.readSaved(id))?.text).toBe(ORIGINAL);
});

test.each(['conflict', 'other-writer'] as const)(
  'standalone %s captures keep the supplied page side rather than crediting the replacing writer',
  async reason => {
    const store = createBrowserStore();
    const {id, version} = await store.create();
    await store.save(id, ORIGINAL, version, {reason: 'other-writer'});
    await store.save(id, EDITED, '2', {reason: 'conflict'});
    await store.versions!.capture(id, notebookText('Page source'), '3', {reason});
    const versions = await readVersionValue(store.versions!.list(id));
    expect(versions.map(entry => entry.isOwnWork)).toEqual([true, false, true]);
    expect(await readVersionValue(store.versions!.read(id, versions.at(-1)!.id))).toBe(
      notebookText('Page source')
    );
  }
);

test('caller extras never enter stored metadata or override its admission fields', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  const capture = {
    reason: 'other-writer' as const,
    origin: 'opaque',
    id: 'poison',
    capturedAt: -1,
    extra: 'unexpected'
  };
  expect(await store.versions!.capture(id, ORIGINAL, version, capture)).toEqual({kind: 'captured'});
  const versions = await readVersionValue(store.versions!.list(id));
  expect(versions[0]).toMatchObject({id: '1', reason: 'other-writer', origin: 'opaque'});
  expect(versions[0].capturedAt).not.toBe(-1);
  expect(versions[0]).not.toHaveProperty('extra');
});

test('revert lineage may name a source removed by the same operations thinning', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  vi.spyOn(Date, 'now').mockReturnValue(1_000);
  for (const index of Array.from({length: MAX_NOTEBOOK_VERSIONS}, (_, index) => index)) {
    await store.versions!.capture(id, notebookText(String(index)), version, {reason: 'other-writer'});
  }
  const selected = await readVersionValue(store.versions!.read(id, '2'));
  expect(await store.versions!.revert(id, '2', version)).toEqual({kind: 'saved', version: '2'});
  expect((await store.readSaved(id))?.text).toBe(selected);
  expect(await readVersionValue(store.versions!.read(id, '2'))).toBeUndefined();
  const versions = await readVersionValue(store.versions!.list(id));
  expect(versions.at(-1)?.revertedFrom).toBe('2');
  expect(await readVersionValue(store.versions!.read(id, versions.at(-1)!.id))).toBe(selected);
});

test('missing revert targets and capture notebooks return refusals without mutating history', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  expect(await store.versions!.revert(id, '999', version)).toMatchObject({kind: 'refused'});
  await store.remove(id);
  expect(await store.versions!.revert(id, '1', version)).toMatchObject({kind: 'refused'});
  expect(await store.versions!.capture(id, ORIGINAL, version, {reason: 'conflict'})).toMatchObject({
    kind: 'refused'
  });
  expect(await readVersionValue(store.versions!.list(id))).toEqual([]);
});

test('a draft-only fallback still conflicts with a real intervening storage write', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create(readNotebookFile(ORIGINAL).notebook!);
  const state = {hasRefused: false, hasCompeted: false};
  const add = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'add')!
    .value as IDBObjectStore['add'];
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (this.name === 'versions' && !state.hasRefused) {
      state.hasRefused = true;
      throw new DOMException('Quota refused capture', 'QuotaExceededError');
    }
    return add.call(this, value, key);
  });
  const transact = Object.getOwnPropertyDescriptor(IDBDatabase.prototype, 'transaction')!
    .value as IDBDatabase['transaction'];
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
    this: IDBDatabase,
    names,
    mode,
    options
  ) {
    if (state.hasRefused && !state.hasCompeted && mode === 'readwrite') {
      state.hasCompeted = true;
      const competing = transact.call(this, names, mode, options).objectStore('drafts');
      const reading = competing.get(id);
      reading.addEventListener('success', () => competing.put({...reading.result, text: EDITED, version: 2}));
    }
    return transact.call(this, names, mode, options);
  });
  expect(await store.save(id, notebookText('Stale fallback'), version)).toEqual({
    kind: 'conflict',
    current: '2'
  });
  expect((await store.readSaved(id))?.text).toBe(EDITED);
  expect(await readVersionValue(store.versions!.list(id))).toEqual([]);
});

test.each(['list', 'read', 'capture', 'revert'] as const)(
  '%s returns an expected storage refusal as an answer',
  async operation => {
    const store = createBrowserStore();
    const {id, version} = await store.create();
    const open = indexedDB.open.bind(indexedDB);
    vi.spyOn(indexedDB, 'open').mockImplementation(name => open(name, 1));
    const operations = {
      list: () => store.versions!.list(id),
      read: () => store.versions!.read(id, '1'),
      capture: () => store.versions!.capture(id, ORIGINAL, version, {reason: 'conflict'}),
      revert: () => store.versions!.revert(id, '1', version)
    };
    expect(await operations[operation]()).toEqual({
      kind: 'refused',
      message: 'This browser refuses to keep notebooks, as a private window may.'
    });
  }
);

/*
 * Helpers.
 */

function notebookText(title: string): string {
  return writeNotebookFile(
    readNotebookFile(`---\ntyperion: 1\ntitle: ${JSON.stringify(title)}\nsummary: ''\n---\n\n${title}.\n`)
      .notebook!
  );
}

/** @sideEffect Observes a native IndexedDB request. */
function nativeRequest<T>(pending: IDBRequest<T>): Promise<T> {
  const {promise, resolve, reject} = createDeferred<T>();
  pending.addEventListener('success', () => resolve(pending.result));
  pending.addEventListener('error', () => reject(pending.error));
  return promise;
}

/** @sideEffect Observes a native IndexedDB transaction. */
function waitForCommit(transaction: IDBTransaction): Promise<void> {
  const {promise, resolve, reject} = createDeferred<void>();
  transaction.addEventListener('complete', () => resolve());
  transaction.addEventListener('abort', () => reject(transaction.error));
  return promise;
}
