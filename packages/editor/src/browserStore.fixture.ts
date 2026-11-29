import {vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import type {NotebookStore, NotebookVersionAnswer} from '#/types/host.ts';

/*
 * Constants.
 */

const DATABASE_NAME = 'typerion';

/*
 * Helpers.
 */

/**
 * Malformed records are invisible to the public list, so isolation clears native rows, not the schema.
 * @sideEffect Clears this test browser's storage.
 */
export async function resetBrowserStore(): Promise<void> {
  if (!(await indexedDB.databases()).some(database => database.name === DATABASE_NAME)) {
    await createBrowserStore().list();
  }
  const opened = createDeferred<IDBDatabase>();
  const opening = indexedDB.open(DATABASE_NAME);
  opening.addEventListener('success', () => opened.resolve(opening.result));
  opening.addEventListener('error', () =>
    opened.reject(opening.error ?? new Error('Notebook test storage could not be opened.'))
  );
  const database = await opened.promise;
  try {
    const transaction = database.transaction(Array.from(database.objectStoreNames), 'readwrite');
    const committed = createDeferred<void>();
    transaction.addEventListener('complete', () => committed.resolve());
    transaction.addEventListener('abort', () =>
      committed.reject(transaction.error ?? new Error('Notebook test storage could not be reset.'))
    );
    for (const name of database.objectStoreNames) {
      transaction.objectStore(name).clear();
    }
    await committed.promise;
  } finally {
    database.close();
  }
  localStorage.clear();
}

/**
 * A store for a page that has gone, as a closed tab's: it holds no page lock, so other pages may take
 * and drop its journals.
 */
export function createClosedPageStore(): NotebookStore {
  const request = vi.spyOn(navigator.locks, 'request').mockResolvedValue(undefined);
  try {
    return createBrowserStore();
  } finally {
    request.mockRestore();
  }
}

/** Unwraps a successful history read so a refusal fails at the boundary. */
export async function readVersionValue<Value>(
  pending: Promise<NotebookVersionAnswer<Value>>
): Promise<Value> {
  const answer = await pending;
  if (answer.kind === 'refused') {
    throw new Error(answer.message);
  }
  return answer.value;
}
