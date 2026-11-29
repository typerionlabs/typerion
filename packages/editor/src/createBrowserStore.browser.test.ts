import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {resetBrowserStore} from '#/browserStore.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {createDraftReplacement} from '#/draftReplacement.ts';
import {createDraftSaver} from '#/draftSaver.ts';
import {AUTOMATIC_VERSION_INTERVAL_MS} from '#/versionCapture.ts';
import {MAX_NOTEBOOK_VERSIONS} from '#/versionThinning.ts';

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
  expect(await store.versions!.list(id)).toEqual([]);
  expect(await store.save(id, EDITED, '7')).toEqual({kind: 'saved', version: '8'});
  expect(await store.versions!.read(id, '1')).toBe(EDITED);
  const upgraded = await nativeRequest(indexedDB.open('typerion'));
  expect(upgraded.version).toBe(2);
  expect(Array.from(upgraded.objectStoreNames)).toEqual(['drafts', 'versions']);
  upgraded.close();
});

test('capture uses two version writes and one draft write, while frequent saves write only the draft', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  const add = vi.spyOn(IDBObjectStore.prototype, 'add');
  const put = vi.spyOn(IDBObjectStore.prototype, 'put');
  const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
  await store.save(id, ORIGINAL, version);
  expect(add).toHaveBeenCalledTimes(2);
  expect(put).toHaveBeenCalledTimes(1);
  add.mockClear();
  put.mockClear();
  await store.save(id, EDITED, '2');
  expect(add).not.toHaveBeenCalled();
  expect(put).toHaveBeenCalledTimes(1);
  now.mockReturnValue(1_000 + AUTOMATIC_VERSION_INTERVAL_MS);
  await store.save(id, notebookText('Later'), '3');
  expect(add).toHaveBeenCalledTimes(2);
  expect(put).toHaveBeenCalledTimes(2);
});

test('listing performs one metadata read and no source reads, loading source only on demand', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.save(id, ORIGINAL, version);
  const get = vi.spyOn(IDBObjectStore.prototype, 'get');
  const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll');
  const rows = await store.versions!.list(id);
  expect(get).not.toHaveBeenCalled();
  expect(getAll).toHaveBeenCalledTimes(1);
  const range = getAll.mock.calls[0][0] as IDBKeyRange;
  expect(range.includes([id, 'metadata', 1])).toBe(true);
  expect(range.includes([id, 'source', 1])).toBe(false);
  expect(await store.versions!.read(id, rows[0].id)).toBe(ORIGINAL);
  expect(get).toHaveBeenCalledTimes(1);
});

test('identical source skips both save and protective capture writes', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.save(id, ORIGINAL, version);
  const add = vi.spyOn(IDBObjectStore.prototype, 'add');
  const put = vi.spyOn(IDBObjectStore.prototype, 'put');
  expect(await store.save(id, ORIGINAL, version)).toEqual({kind: 'saved', version: '2'});
  await store.versions!.capture(id, ORIGINAL, '2', {reason: 'conflict'});
  expect(add).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
  expect((await store.versions!.list(id)).map(row => row.id)).toEqual(['1']);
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
  const versions = await store.versions!.list(id);
  expect(versions.length).toBeLessThanOrEqual(MAX_NOTEBOOK_VERSIONS);
  expect(versions[0].id).toBe('1');
  expect(versions.slice(-8).map(row => row.id)).toEqual(['53', '54', '55', '56', '57', '58', '59', '60']);
  expect(await store.versions!.read(id, '2')).toBeUndefined();
  expect(await store.versions!.read(id, '60')).toBe(notebookText('59'));
  const database = await nativeRequest(indexedDB.open('typerion'));
  expect(await nativeRequest(database.transaction('versions').objectStore('versions').count())).toBe(
    versions.length * 2
  );
  database.close();
});

test('reverting twice copies forward and returns to the original current source and title', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.save(id, ORIGINAL, version);
  await store.save(id, EDITED, '2');
  expect(await store.versions!.revert(id, '1', '3')).toEqual({kind: 'saved', version: '4'});
  expect((await store.readSaved(id))?.text).toBe(ORIGINAL);
  expect((await store.list())[0].title).toBe('Original');
  const versions = await store.versions!.list(id);
  expect(versions.map(row => row.reason)).toEqual(['automatic', 'before-revert', 'revert']);
  expect(versions.at(-1)?.revertedFrom).toBe('1');
  expect(await store.versions!.revert(id, '2', '4')).toEqual({kind: 'saved', version: '5'});
  expect((await store.readSaved(id))?.text).toBe(EDITED);
  expect((await store.list())[0].title).toBe('Edited');
  expect(
    await Promise.all((await store.versions!.list(id)).map(row => store.versions!.read(id, row.id)))
  ).toEqual([ORIGINAL, EDITED, ORIGINAL, EDITED]);
});

test('stale revert and capture do not change source or history', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.save(id, ORIGINAL, version);
  const before = await store.versions!.list(id);
  expect(await store.versions!.revert(id, '1', version)).toEqual({kind: 'conflict', current: '2'});
  expect(await store.versions!.capture(id, EDITED, version, {reason: 'conflict'})).toEqual({
    kind: 'conflict',
    current: '2'
  });
  expect(await store.versions!.list(id)).toEqual(before);
  expect((await store.readSaved(id))?.text).toBe(ORIGINAL);
});

test('deleting the notebook removes all versions in the same atomic operation', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.save(id, ORIGINAL, version);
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
  expect(await store.versions!.read(id, '1')).toBe(ORIGINAL);
  vi.restoreAllMocks();
  await store.remove(id);
  expect(await store.readSaved(id)).toBeUndefined();
  expect(await store.versions!.list(id)).toEqual([]);
  expect(await store.versions!.read(id, '1')).toBeUndefined();
});

test('two tab stores admit one competing save and capture only the accepted source', async () => {
  const first = createBrowserStore();
  const second = createBrowserStore();
  const {id, version} = await first.create();
  const answers = await Promise.all([first.save(id, ORIGINAL, version), second.save(id, EDITED, version)]);
  expect(answers.filter(answer => answer.kind === 'saved')).toHaveLength(1);
  expect(answers.filter(answer => answer.kind === 'conflict')).toHaveLength(1);
  const saved = (await first.readSaved(id))!;
  expect(await first.versions!.read(id, '1')).toBe(saved.text);
  expect((await second.versions!.list(id)).map(row => row.id)).toEqual(['1']);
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
    expect(await store.versions!.list(id)).toEqual([]);
  }
);

test('quota refusal during revert leaves both the current draft and retained versions intact', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.save(id, ORIGINAL, version);
  await store.save(id, EDITED, '2');
  const before = await store.versions!.list(id);
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
    throw new DOMException('Quota refused the version', 'QuotaExceededError');
  });
  await expect(store.versions!.revert(id, '1', '3')).rejects.toThrow("This browser's storage is full.");
  expect((await store.readSaved(id))?.text).toBe(EDITED);
  expect(await store.versions!.list(id)).toEqual(before);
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
  expect(await store.versions!.read(id, '1')).toBe(ORIGINAL);
  expect(await store.versions!.read(id, '2')).toBe(other);
  expect((await store.versions!.list(id)).at(-1)?.reason).toBe('conflict');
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
  const versions = await store.versions!.list(id);
  expect(await store.versions!.read(id, versions.at(-1)!.id)).toBe(unsaved);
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
  const capture = vi.spyOn(store.versions!, 'capture').mockRejectedValue(new Error('Capture refused.'));
  await expect(replace(async () => ({version: opening.version}))).rejects.toThrow('Capture refused.');
  expect(saver.readText()).toBe(EDITED);
  expect(saver.readLife()).toBe('live');
  expect(installed.text).toBe('');
  expect(Object.values(localStorage).some(value => value.includes('Edited'))).toBe(true);
  saver.discard();
  capture.mockRestore();
});

/*
 * Helpers.
 */

function notebookText(title: string): string {
  return `---\ntyperion: 1\ntitle: ${title}\nsummary: ''\n---\n\n${title}.\n`;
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
