import {beforeEach, expect, onTestFinished, test} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {clearBrowserHistory} from '#/browserHistoryClear.ts';
import {resetBrowserStore} from '#/browserStore.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';

/*
 * Tests.
 */

beforeEach(resetBrowserStore);

test('an asynchronous transaction abort preserves disk history and sends no revocation', async () => {
  const store = createBrowserStore();
  const {id, version} = await store.create();
  await store.versions!.capture(id, 'retained private source', version, {reason: 'conflict'});
  const database = await nativeRequest(indexedDB.open('typerion'));
  onTestFinished(() => database.close());
  const channelName = `history-clear:${id}`;
  const channel = new BroadcastChannel(channelName);
  const barrier = new BroadcastChannel(channelName);
  onTestFinished(() => {
    channel.close();
    barrier.close();
  });
  const delivered = createDeferred<void>();
  const notices = new Set<unknown>();
  channel.addEventListener('message', event => {
    if (event.data === 'delivered') {
      delivered.resolve();
    } else {
      notices.add(event.data);
    }
  });
  await expect(
    clearBrowserHistory(
      [id],
      work => {
        const transaction = database.transaction('versions', 'readwrite');
        const committed = createDeferred<void>();
        transaction.addEventListener('complete', () => committed.resolve());
        transaction.addEventListener('abort', () =>
          committed.reject(new DOMException('History write aborted.', 'AbortError'))
        );
        const history = transaction.objectStore('versions');
        work(history);
        history.getKey([id, 'source', 1]).addEventListener('success', () => transaction.abort());
        return committed.promise;
      },
      'seal:',
      channelName
    )
  ).rejects.toThrow('History write aborted.');
  barrier.postMessage('delivered');
  await delivered.promise;
  expect([...notices]).toEqual([]);
  expect(
    await nativeRequest(
      database
        .transaction('versions')
        .objectStore('versions')
        .getAllKeys(IDBKeyRange.bound([id], [id, []]))
    )
  ).toEqual([
    [id, 'metadata', 1],
    [id, 'source', 1]
  ]);
  expect(
    await nativeRequest(database.transaction('versions').objectStore('versions').get([id, 'source', 1]))
  ).toMatchObject({text: 'retained private source'});
  expect(
    await nativeRequest(database.transaction('versions').objectStore('versions').get(`seal:${id}`))
  ).toBeUndefined();
});

/*
 * Helpers.
 */

function nativeRequest<Result>(pending: IDBRequest<Result>): Promise<Result> {
  const settled = createDeferred<Result>();
  pending.addEventListener('success', () => settled.resolve(pending.result));
  pending.addEventListener('error', () => settled.reject(pending.error));
  return settled.promise;
}
