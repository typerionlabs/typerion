import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {createClosedPageStore} from '#/browserStore.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {createDraftSaver} from '#/draftSaver.ts';
import type {SaveState} from '#/draftSaver.ts';
import type {NotebookStore} from '#/types/host.ts';

/*
 * Constants.
 */

/** Long enough for a second notice of one change to arrive, were one sent. */
const LATE_NOTICE_MS = 50;

/*
 * Tests.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(async () => {
  localStorage.clear();
  const store = createBrowserStore();
  for (const {id} of await store.list()) {
    await store.remove(id);
  }
});

test('a saved edit is what a new page opens', async () => {
  const {id} = await createBrowserStore().create();
  const opened = await createBrowserStore().open(id);
  const edited = `${opened!.text}\n`;

  await createBrowserStore().save(id, edited, opened!.version);

  const reopened = await createBrowserStore().open(id);
  expect(reopened?.text).toBe(edited);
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

test('a save that lands moves a journal written over its version, so the next open has no false conflict', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  store.journal(id, 'journaled after the save left', opened!.version);

  const saved = await store.save(id, 'saved', opened!.version);

  expect(await store.open(id)).toMatchObject({
    text: 'journaled after the save left',
    version: saved.kind === 'saved' ? saved.version : 'missing',
    conflict: undefined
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
  const saver = createDraftSaver(reloaded, (await reloaded.open(id))!, state => states.push(state));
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
  const saver = createDraftSaver(store, opened, () => undefined);
  saver.edit(() => 'older');
  saver.leave();
  saver.edit(() => 'newer');
  saver.leave();
  await saves[0];

  expect(await createBrowserStore().open(id)).toMatchObject({text: 'newer', conflict: undefined});
});

test("one tab's save never drops another tab's journal", async () => {
  const first = createBrowserStore();
  const second = createClosedPageStore();
  const {id} = await first.create();
  const firstSaver = createDraftSaver(first, (await first.open(id))!, () => undefined);
  const secondSaver = createDraftSaver(second, (await second.open(id))!, () => undefined);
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
  const firstSaver = createDraftSaver(first, (await first.open(id))!, () => undefined);
  const states: SaveState[] = [];
  const secondSaver = createDraftSaver(second, (await second.open(id))!, state => states.push(state));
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

test("a page's own journal replaces the one it adopted, so a later page never sees the older text", async () => {
  const first = createClosedPageStore();
  const {id} = await first.create();
  first.journal(id, 'first', (await first.open(id))!.version);
  const second = createClosedPageStore();
  const neverLands: NotebookStore = {...second, save: () => new Promise(() => undefined)};
  const secondSaver = createDraftSaver(neverLands, (await second.open(id))!, () => undefined);
  secondSaver.edit(() => 'second');
  secondSaver.leave();

  expect(await createBrowserStore().open(id)).toMatchObject({
    text: 'second',
    conflict: undefined,
    journals: [expect.any(String)]
  });
});

test('Keep mine resolves every journal its opening listed', async () => {
  const first = createClosedPageStore();
  const {id} = await first.create();
  const {version} = (await first.open(id))!;
  first.journal(id, 'first', version);
  createClosedPageStore().journal(id, 'second', version);
  const page = createBrowserStore();
  const opening = (await page.open(id))!;

  await createDraftSaver(page, opening, () => undefined).keepMine();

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

  createDraftSaver(reloaded, adopted, state => states.push(state)).start();

  await vi.waitFor(() => expect(states.at(-1)).toEqual({kind: 'saved'}));
});

/*
 * Helpers.
 */

/** Waits until the draft's saved text is `text`. */
async function waitForSaved(store: NotebookStore, id: string, text: string): Promise<void> {
  await vi.waitFor(async () => expect((await store.open(id))?.savedText).toBe(text));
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
