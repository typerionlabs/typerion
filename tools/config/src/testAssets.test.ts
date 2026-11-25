import {createHash} from 'node:crypto';
import {mkdtemp, readdir, readFile, rm, utimes, writeFile} from 'node:fs/promises';
import {homedir, tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, expect, test, vi} from 'vite-plus/test';

import {createTestAssetCache, installTestAssetFetch, readAssetsRoot} from '#/testAssets.ts';

/*
 * Constants.
 */

const roots = new Set<string>();
const URL = 'https://webr.r-wasm.org/v0.6.0/R.wasm';
const CONTENT = 'pinned runtime bytes';
const DAY_MS = 86_400_000;

/*
 * Tests.
 */

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await Promise.all([...roots].map(root => rm(root, {recursive: true, force: true})));
  roots.clear();
});

test('another checkout reads verified bytes with no network and reports zero downloads', async () => {
  const root = await createRoot();
  const fetchFile = vi.fn<typeof fetch>().mockResolvedValue(new Response(CONTENT));
  const first = createTestAssetCache({root, fetchFile, report: () => undefined});
  const concurrent = createTestAssetCache({root, fetchFile, report: () => undefined});
  await Promise.all([first.read(URL), first.read(URL), concurrent.read(URL)]);
  expect(fetchFile).toHaveBeenCalledTimes(1);

  const offline = vi.fn<typeof fetch>().mockRejectedValue(new Error('No network'));
  const report = vi.fn();
  const second = createTestAssetCache({root, fetchFile: offline, report});
  expect((await second.read(URL)).body.toString()).toBe(CONTENT);
  expect(offline).not.toHaveBeenCalled();
  second.report();
  expect(report).toHaveBeenCalledWith('[test-assets] 0 network URLs, 1 cached URLs');
});

test('a browser cache bypasses an installed Node fetch cache instead of waiting on its own lock', async () => {
  const root = await createRoot();
  vi.stubEnv('TYPERION_TEST_ASSETS', root);
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response(CONTENT)));
  const restore = installTestAssetFetch();
  try {
    // A nested cache would hold its own lock. Fail here rather than hold the suite.
    vi.stubGlobal(
      'fetch',
      new Proxy(globalThis.fetch, {
        apply() {
          throw new Error('The cache recursed through its installed fetch wrapper.');
        }
      })
    );
    const cache = createTestAssetCache({root, report: () => undefined});
    expect((await cache.read(URL)).body.toString()).toBe(CONTENT);
  } finally {
    restore();
  }
});

test('unconfigured internet origins fail closed while loopback fixture servers stay usable', async () => {
  const root = await createRoot();
  const fetchFile = vi.fn<typeof fetch>().mockResolvedValue(new Response('local fixture'));
  vi.stubEnv('TYPERION_TEST_ASSETS', root);
  vi.stubGlobal('fetch', fetchFile);
  const restore = installTestAssetFetch();
  try {
    for (const url of ['http://unconfigured.example/asset.js', 'https://unconfigured.example/asset.js']) {
      await expect(fetch(url)).rejects.toThrow('The offline test cache has no fixture');
    }
    expect(await (await fetch('http://fixture.localhost/asset.js')).text()).toBe('local fixture');
    expect(fetchFile).toHaveBeenCalledTimes(1);
  } finally {
    restore();
  }
});

test('DuckDB extensions replay through the same verified cache without another network read', async () => {
  const root = await createRoot();
  const fetchFile = vi.fn<typeof fetch>().mockResolvedValue(new Response(CONTENT));
  vi.stubEnv('TYPERION_TEST_ASSETS', root);
  vi.stubGlobal('fetch', fetchFile);
  const restore = installTestAssetFetch();
  const url = 'https://extensions.duckdb.org/v1.4.3/wasm_eh/json.duckdb_extension.wasm';
  try {
    expect(await (await fetch(url)).text()).toBe(CONTENT);
    expect(await (await fetch(url)).text()).toBe(CONTENT);
    expect(fetchFile).toHaveBeenCalledTimes(1);
  } finally {
    restore();
  }
});

test('a corrupt cached body refills rather than executing unchecked bytes', async () => {
  const root = await createRoot();
  const cache = createTestAssetCache({
    root,
    fetchFile: async () => new Response(CONTENT),
    report: () => undefined
  });
  await cache.read(URL);
  const key = createHash('sha256').update(URL).digest('hex');
  const path = join(root, 'http-v1', key);
  const entry = JSON.parse(await readFile(join(path, 'entry.json'), 'utf8')) as {sha256: string};
  await writeFile(join(path, entry.sha256), 'interrupted or damaged');
  expect((await cache.read(URL)).body.toString()).toBe(CONTENT);
});

test('pruning removes unused versions but preserves a version another checkout just read', async () => {
  const root = await createRoot();
  const cache = createTestAssetCache({
    root,
    fetchFile: async () => new Response(CONTENT),
    report: () => undefined
  });
  const oldUrl = URL.replace('0.6.0', '0.5.0');
  await cache.read(oldUrl);
  await cache.read(URL);
  const old = new Date(Date.now() - 31 * DAY_MS);
  const folder = join(root, 'http-v1');
  for (const name of await readdir(folder)) {
    await utimes(join(folder, name), old, old);
  }
  await cache.read(URL);
  await cache.prune();
  expect(await readdir(folder)).toEqual([createHash('sha256').update(URL).digest('hex')]);
});

test('server outages are never persisted as usable dependencies', async () => {
  const root = await createRoot();
  const fetchFile = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('unavailable', {status: 503}))
    .mockResolvedValueOnce(new Response(CONTENT));
  const cache = createTestAssetCache({root, fetchFile, report: () => undefined});
  expect((await cache.read(URL)).status).toBe(503);
  expect((await cache.read(URL)).body.toString()).toBe(CONTENT);
});

test('cache overrides must be absolute and platform defaults stay outside checkouts', () => {
  expect(readAssetsRoot({TYPERION_TEST_ASSETS: '/cache/assets'})).toBe('/cache/assets');
  expect(() => readAssetsRoot({TYPERION_TEST_ASSETS: './assets'})).toThrow('absolute directory');
  expect(readAssetsRoot({})).toMatch(/(?:Library\/Caches|\.cache)\/typerion-test-assets$/);
});

test('Linux uses an absolute XDG cache root and treats an empty setting as omitted', () => {
  vi.stubGlobal('process', Object.create(process, {platform: {value: 'linux'}}));
  expect(readAssetsRoot({XDG_CACHE_HOME: ''})).toBe(join(homedir(), '.cache', 'typerion-test-assets'));
  expect(readAssetsRoot({XDG_CACHE_HOME: '/cache'})).toBe('/cache/typerion-test-assets');
  expect(() => readAssetsRoot({XDG_CACHE_HOME: './cache'})).toThrow('XDG_CACHE_HOME');
  expect(readAssetsRoot({TYPERION_TEST_ASSETS: '/cache/shared', XDG_CACHE_HOME: './unused'})).toBe(
    '/cache/shared'
  );
});

/*
 * Helpers.
 */

/** @sideEffect Creates an isolated cache removed after the test. */
async function createRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'typerion-assets-'));
  roots.add(root);
  return root;
}
