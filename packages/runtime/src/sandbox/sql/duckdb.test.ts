import {afterEach, expect, test, vi} from 'vite-plus/test';

import {loadSqlDatabase} from '#/sandbox/sql/duckdb.ts';

/*
 * Tests.
 */

afterEach(() => vi.unstubAllGlobals());

test('rejects changed engine bytes before starting a Worker', async () => {
  const worker = vi.fn(() => {
    throw new Error('Unverified code ran.');
  });
  const fetcher = vi.fn(() => Promise.resolve(new Response('changed DuckDB bytes')));
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('Worker', worker);
  await expect(loadSqlDatabase()).rejects.toThrow();
  expect(worker).not.toHaveBeenCalled();
});

test('reports a missing runtime asset by URL and status', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('missing', {status: 503})));
  const opening = loadSqlDatabase();
  await expect(opening).rejects.toThrow(/https:\/\/\S+/);
  await expect(opening).rejects.toThrow(/\b503\b/);
});
