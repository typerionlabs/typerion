import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {createRunningRecord} from '#/runningRecord.ts';
import type {RecordStorage, TabLocks} from '#/runningRecord.ts';

/*
 * Constants.
 */

const PATH = '/drafts/example/edit';
const START = 1_000_000;

/*
 * Tests.
 */

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

test('a stale tab yields its unfinished cells once, but a live tab does not', async () => {
  const storage = createStorage();
  const tab = createRunningRecord(PATH, storage, undefined);
  tab.start('spin');
  const visit = createRunningRecord(PATH, storage, undefined);
  expect(await visit.takeFrozenCells()).toEqual([]);
  vi.setSystemTime(START + 60_000);
  expect(await visit.takeFrozenCells()).toEqual(['spin']);
  expect(await visit.takeFrozenCells()).toEqual([]);
});

test('leaving during a long healthy run holds nothing for the next visit', async () => {
  const storage = createStorage();
  const tab = createRunningRecord(PATH, storage, createLocks());
  tab.start('slow');
  await vi.advanceTimersByTimeAsync(30_000);
  tab.leave();
  expect(await createRunningRecord(PATH, storage, undefined).takeFrozenCells()).toEqual([]);
});

test('a live tab whose renewals stall keeps its runs until its lock is released', async () => {
  const storage = createStorage();
  const locks = createLocks();
  createRunningRecord(PATH, storage, locks).start('busy');
  vi.setSystemTime(START + 60_000);
  const visit = createRunningRecord(PATH, storage, locks);
  expect(await visit.takeFrozenCells()).toEqual([]);
  locks.held.clear();
  expect(await visit.takeFrozenCells()).toEqual(['busy']);
});

test('a live tab can hold a lost-frame cell for another visit and forget it when retried', async () => {
  const storage = createStorage();
  const tab = createRunningRecord(PATH, storage, undefined);
  tab.start('bomb');
  tab.hold(['bomb']);
  tab.end('bomb');
  expect(await createRunningRecord(PATH, storage, undefined).takeFrozenCells()).toEqual(['bomb']);
  tab.hold(['bomb']);
  tab.forget(['bomb']);
  expect(await createRunningRecord(PATH, storage, undefined).takeFrozenCells()).toEqual([]);
});

test('a released Web Lock yields a crashed tab immediately while a live lock does not', async () => {
  const storage = createStorage();
  const locks = createLocks();
  const tab = createRunningRecord(PATH, storage, locks);
  tab.start('bomb');
  const visit = createRunningRecord(PATH, storage, locks);
  expect(await visit.takeFrozenCells()).toEqual([]);
  locks.held.clear();
  expect(await visit.takeFrozenCells()).toEqual(['bomb']);
});

test('finished runs leave nothing, and notebook paths cannot consume each other', async () => {
  const storage = createStorage();
  const tab = createRunningRecord(PATH, storage, undefined);
  tab.start('done');
  tab.end('done');
  createRunningRecord(`${PATH}:other`, storage, undefined).start('elsewhere');
  vi.setSystemTime(START + 60_000);
  expect(await createRunningRecord(PATH, storage, undefined).takeFrozenCells()).toEqual([]);
});

test('renewals keep a long run live until it ends', async () => {
  const storage = createStorage();
  const tab = createRunningRecord(PATH, storage, undefined);
  tab.start('long');
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await createRunningRecord(PATH, storage, undefined).takeFrozenCells()).toEqual([]);
  tab.end('long');
  vi.setSystemTime(START + 60_000);
  expect(await createRunningRecord(PATH, storage, undefined).takeFrozenCells()).toEqual([]);
});

test('malformed records and refusing storage never supply a cell', async () => {
  const storage = createStorage();
  storage.setItem(`typerion:running:${encodeURIComponent(PATH)}:bad`, '{"cells":[42],"stamp":0}');
  storage.setItem(`typerion:running:${encodeURIComponent(PATH)}:broken`, '{');
  expect(await createRunningRecord(PATH, storage, undefined).takeFrozenCells()).toEqual([]);
  const refused = {
    ...storage,
    setItem: () => {
      throw new Error('Full');
    },
    removeItem: () => {
      throw new Error('Refused');
    },
    getItem: () => {
      throw new Error('Refused');
    }
  };
  const tab = createRunningRecord(PATH, refused, undefined);
  tab.start('spin');
  tab.hold(['spin']);
  tab.end('spin');
  tab.forget(['spin']);
  tab.leave();
  expect(await tab.takeFrozenCells()).toEqual([]);
});

/*
 * Helpers.
 */

function createStorage(): RecordStorage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
    removeItem: (key: string) => {
      items.delete(key);
    }
  };
}

function createLocks(): TabLocks & {readonly held: Set<string>} {
  const held = new Set<string>();
  return {
    held,
    request: (name: string, _callback: () => Promise<unknown>) => {
      held.add(name);
      return new Promise<never>(() => {});
    },
    query: () => Promise.resolve({held: [...held].map(name => ({name}))})
  };
}
