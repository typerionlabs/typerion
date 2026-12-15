import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {computeFolderSandboxLabel, createFolderStore} from '#/lib/folderStore.ts';

/*
 * Types.
 */

type Answers = Readonly<Record<string, unknown>>;

type Asked = {
  readonly operation: string;
  readonly options?: {readonly json?: {readonly id?: string}; readonly searchParams?: {readonly id?: string}};
};

/*
 * Constants.
 */

const answers = vi.hoisted(() => ({current: {} as Answers, asked: [] as Asked[]}));

vi.mock('#/lib/folderClient.ts', () => ({
  FOLDER_API_PATH: '/api/folder/',
  askFolder: (_schema: unknown, operation: string, options?: Asked['options']) => {
    answers.asked.push({operation, options});
    return Promise.resolve(answers.current[operation]);
  }
}));

const UNTITLED = 'untitled.typerion.md';

const STARS = 'stars.typerion.md';

const MOVED_SAVE = {save: {kind: 'saved', version: 'v2', id: STARS}};

/** Every stream the store opened, newest last. */
const streams: FakeEventSource[] = [];

/*
 * Tests.
 */

beforeEach(() => {
  streams.length = 0;
  answers.asked.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a folder notebook’s sandbox is a host name of its own, the same for the same path', () => {
  const label = computeFolderSandboxLabel('notes/stars.typerion.md');
  expect(label).toMatch(/^file-[a-z2-7]{13}$/);
  expect(computeFolderSandboxLabel('notes/stars.typerion.md')).toBe(label);
  expect(computeFolderSandboxLabel('notes/stars-2.typerion.md')).not.toBe(label);
});

test.each([
  {
    write: 'create',
    answers: {create: {id: 'stars.typerion.md', version: 'v1'}},
    run: (store: ReturnType<typeof createFolderStore>) => store.create()
  },
  {
    write: 'save',
    answers: {save: {kind: 'saved', version: 'v2'}},
    run: (store: ReturnType<typeof createFolderStore>) => store.save('stars.typerion.md', 'text', 'v1')
  },
  {
    write: 'remove',
    answers: {remove: {kind: 'removed'}},
    run: (store: ReturnType<typeof createFolderStore>) => store.remove('stars.typerion.md')
  },
  {
    write: 'revert',
    answers: {revert: {kind: 'saved', version: 'v3'}},
    run: (store: ReturnType<typeof createFolderStore>) =>
      store.versions?.revert('stars.typerion.md', 'a', 'v2')
  }
])('a $write the page makes tells its listeners at once, with no word from the stream', async scenario => {
  answers.current = scenario.answers;
  const store = createFolderStore();
  const onChange = vi.fn();
  const unsubscribe = store.subscribe(onChange);
  await scenario.run(store);
  expect(onChange).toHaveBeenCalledWith();
  unsubscribe();
});

test('a stream closed when every listener left refreshes the list when it opens again', () => {
  const store = createFolderStore();
  const first = store.subscribe(vi.fn());
  streams[0]!.fire('open');
  first();
  const onChange = vi.fn();
  const unsubscribe = store.subscribe(onChange);
  expect(streams).toHaveLength(2);
  streams[1]!.fire('open');
  expect(onChange).toHaveBeenCalledWith();
  unsubscribe();
});

test('a save that moves the file sends the editor’s later requests to its new path, and the address follows', async () => {
  answers.current = MOVED_SAVE;
  const store = createFolderStore();
  const onMove = vi.fn();
  store.subscribeMoves(onMove);
  const session = store.readSession(UNTITLED);

  expect(await store.save(UNTITLED, 'titled', 'v1')).toEqual({kind: 'saved', version: 'v2'});

  expect(onMove).toHaveBeenCalledOnce();
  expect(store.readCurrentId(UNTITLED)).toBe(STARS);
  expect(store.readSession(STARS)).toEqual(session);
  answers.current = {save: {kind: 'saved', version: 'v3'}, versions: {kind: 'ok', value: []}};
  await store.save(UNTITLED, 'edited', 'v2');
  await store.versions?.list(UNTITLED);
  expect(answers.asked.slice(-2).map(readAskedId)).toEqual([STARS, STARS]);
});

test('a change heard at the new path reaches the editor that opened the old one', async () => {
  answers.current = MOVED_SAVE;
  const store = createFolderStore();
  const onChange = vi.fn();
  store.subscribe(onChange);
  await store.save(UNTITLED, 'titled', 'v1');

  streams[0]!.fire('message', JSON.stringify({ids: [STARS]}));

  expect(onChange).toHaveBeenCalledWith({notebookId: UNTITLED, isMissed: true});
  expect(onChange).toHaveBeenCalledWith({notebookId: STARS, isMissed: true});
});

test('a new notebook at the old path takes it back, while a write over the moved one’s version still reaches it', async () => {
  answers.current = MOVED_SAVE;
  const store = createFolderStore();
  await store.save(UNTITLED, 'titled', 'v1');
  const moved = store.readSession(STARS);
  answers.current = {create: {id: UNTITLED, version: 'n1'}, save: {kind: 'saved', version: 'v3'}};

  await store.create();

  expect(store.readCurrentId(UNTITLED)).toBe(UNTITLED);
  expect(store.readSession(STARS).id).toBe(STARS);
  expect(store.readSession(UNTITLED).key).not.toBe(moved.key);
  await store.save(UNTITLED, 'last edit', 'v2');
  await store.save(UNTITLED, 'new notebook', 'n1');
  expect(answers.asked.slice(-2).map(readAskedId)).toEqual([STARS, UNTITLED]);
});

test('only a list asked for after a move takes the old path back when it shows a notebook there', async () => {
  const early = Promise.withResolvers<unknown>();
  answers.current = {...MOVED_SAVE, notebooks: early.promise};
  const store = createFolderStore();
  const listed = store.list();
  await store.save(UNTITLED, 'titled', 'v1');
  early.resolve({notebooks: [{id: UNTITLED, title: 'untitled', editedAt: 1}]});
  await listed;
  expect(store.readCurrentId(UNTITLED)).toBe(STARS);

  answers.current = {notebooks: {notebooks: [{id: UNTITLED, title: 'untitled', editedAt: 2}]}};
  await store.list();

  expect(store.readCurrentId(UNTITLED)).toBe(UNTITLED);
});

/*
 * Helpers.
 */

function readAskedId(asked: Asked): string | undefined {
  return asked.options?.json?.id ?? asked.options?.searchParams?.id;
}

/** Stands in for the browser's `EventSource`, opened only when a test says so. */
class FakeEventSource {
  readonly #listeners = new Map<string, Set<(event: {data?: unknown}) => void>>();

  constructor() {
    streams.push(this);
  }

  addEventListener(type: string, listener: (event: {data?: unknown}) => void): void {
    const listeners = this.#listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.#listeners.set(type, listeners);
  }

  close(): void {
    this.#listeners.clear();
  }

  /** @sideEffect Calls the listeners for `type`. */
  fire(type: string, data?: string): void {
    for (const listener of this.#listeners.get(type) ?? []) {
      listener({data});
    }
  }
}
