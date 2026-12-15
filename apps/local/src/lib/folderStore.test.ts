import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {computeFolderSandboxLabel, createFolderStore} from '#/lib/folderStore.ts';

/*
 * Types.
 */

type Answers = Readonly<Record<string, unknown>>;

/*
 * Constants.
 */

const answers = vi.hoisted(() => ({current: {} as Answers}));

vi.mock('#/lib/folderClient.ts', () => ({
  FOLDER_API_PATH: '/api/folder/',
  askFolder: (_schema: unknown, operation: string) => Promise.resolve(answers.current[operation])
}));

/** Every stream the store opened, newest last. */
const streams: FakeEventSource[] = [];

/*
 * Tests.
 */

beforeEach(() => {
  streams.length = 0;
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

/*
 * Helpers.
 */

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
  fire(type: string): void {
    for (const listener of this.#listeners.get(type) ?? []) {
      listener({});
    }
  }
}
