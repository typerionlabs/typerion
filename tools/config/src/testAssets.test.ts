import {createHash} from 'node:crypto';
import {mkdtemp, readdir, readFile, rm, utimes, writeFile} from 'node:fs/promises';
import {homedir, tmpdir} from 'node:os';
import {join} from 'node:path';

import {firefox} from 'playwright';
import {afterEach, beforeEach, expect, test, vi} from 'vite-plus/test';

import {cacheTestAssets, createTestAssetCache, installTestAssetFetch, readAssetsRoot} from '#/testAssets.ts';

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

beforeEach(() => {
  vi.stubEnv('TYPERION_TEST_ASSETS_MODE', 'fill');
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await Promise.all([...roots].map(root => rm(root, {recursive: true, force: true})));
  roots.clear();
});

test('Firefox reads a redirected dependency offline without sending the suite address to its CDN', async () => {
  const root = await createRoot();
  const url = 'https://esm.sh/cache-fixture@~1.0.0/index.d.ts';
  const finalUrl = 'https://esm.sh/cache-fixture@1.0.0/index.d.ts';
  const response = new Response(CONTENT, {headers: {'access-control-allow-origin': '*'}});
  Object.defineProperties(response, {url: {value: finalUrl}, redirected: {value: true}});
  await createTestAssetCache({root, fetchFile: async () => response}).read(url);
  vi.stubEnv('TYPERION_TEST_ASSETS', root);
  vi.stubEnv('TYPERION_TEST_ASSETS_MODE', 'strict');
  const browser = await firefox.launch({headless: true});
  try {
    const context = await browser.newContext({extraHTTPHeaders: {'cf-connecting-ip': '2001:db8::1'}});
    await cacheTestAssets({context});
    await context.route(finalUrl, route => route.abort('blockedbyclient'));
    const page = await context.newPage();
    const body = await page.evaluate(async url => (await fetch(url)).text(), url);
    expect(body).toBe(CONTENT);
  } finally {
    await browser.close();
  }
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
  const fetchFile = vi.fn<typeof fetch>().mockImplementation(async () => new Response('local fixture'));
  vi.stubEnv('TYPERION_TEST_ASSETS', root);
  vi.stubGlobal('fetch', fetchFile);
  const restore = installTestAssetFetch();
  try {
    for (const url of ['http://unconfigured.com/asset.js', 'https://unconfigured.com/asset.js']) {
      await expect(fetch(url)).rejects.toThrow('The offline test cache has no fixture');
    }
    for (const url of [
      'http://fixture.localhost/asset.js',
      'https://other.invalid/data/stars.csv',
      'https://invalid/asset.js',
      'https://fixture.test/asset.js',
      'https://test/asset.js',
      'https://fixture.example/asset.js',
      'https://example/asset.js',
      'https://example.com/asset.js',
      'https://cdn.example.com/asset.js',
      'https://example.org/asset.js',
      'https://cdn.example.org/asset.js',
      'https://example.net/asset.js',
      'https://cdn.example.net/asset.js'
    ]) {
      expect(await (await fetch(url)).text()).toBe('local fixture');
    }
  } finally {
    restore();
  }
});

test('a DuckDB extension miss fills once, lists the miss at teardown, and then works strictly offline', async () => {
  const root = await createRoot();
  const url = 'https://extensions.duckdb.org/v1.4.3/wasm_eh/json.duckdb_extension.wasm';
  const fetchFile = vi.fn<typeof fetch>().mockResolvedValue(new Response(CONTENT));
  const report = vi.fn();
  const strict = createTestAssetCache({root, fetchFile, mode: 'strict', report});
  await expect(strict.read(url)).rejects.toThrow('strict offline test cache has no fixture');
  expect(fetchFile).not.toHaveBeenCalled();
  const filling = createTestAssetCache({root, fetchFile, report});
  await Promise.all([filling.read(url), filling.read(url)]);
  expect(fetchFile).toHaveBeenCalledTimes(1);
  filling.report();
  expect(report).toHaveBeenCalledWith(`[test-assets] miss ${url}`);
  expect((await strict.read(url)).body.toString()).toBe(CONTENT);
  expect(fetchFile).toHaveBeenCalledTimes(1);
});

test('a refused webR archive alias replays offline so the loader can try the canonical archive', async () => {
  const root = await createRoot();
  const url = 'https://repo.r-wasm.org/bin/emscripten/contrib/4.6/glue_1.8-1.tgz';
  const fetchFile = vi.fn<typeof fetch>().mockResolvedValue(new Response('AccessDenied', {status: 403}));
  const filling = createTestAssetCache({root, fetchFile, report: () => undefined});
  await filling.read(url);
  const strict = createTestAssetCache({root, fetchFile, mode: 'strict', report: () => undefined});
  const replay = await strict.read(url);
  expect([replay.status, replay.body.toString()]).toEqual([403, 'AccessDenied']);
  expect(fetchFile).toHaveBeenCalledTimes(1);
});

test('direct cache consumers cannot download synthetic or unapproved hosts', async () => {
  const root = await createRoot();
  const fetchFile = vi.fn<typeof fetch>();
  const cache = createTestAssetCache({root, fetchFile});
  await expect(cache.read('https://cdn.example.test/beacon.js')).rejects.toThrow('does not allow');
  await expect(cache.read('https://unconfigured.invalid/asset.js')).rejects.toThrow('does not allow');
  await expect(
    cache.read('https://raw.githubusercontent.com/another-owner/source/main/code.lua')
  ).rejects.toThrow('does not allow');
  expect(fetchFile).not.toHaveBeenCalled();
});

test('strict mode from config refuses a corrupt entry without using the network', async () => {
  const root = await createRoot();
  const fetchFile = vi.fn<typeof fetch>().mockResolvedValue(new Response(CONTENT));
  await createTestAssetCache({root, fetchFile}).read(URL);
  const path = join(root, 'http-v1', createHash('sha256').update(URL).digest('hex'));
  const entry = JSON.parse(await readFile(join(path, 'entry.json'), 'utf8')) as {sha256: string};
  await writeFile(join(path, entry.sha256), 'damaged');
  vi.stubEnv('TYPERION_TEST_ASSETS_MODE', 'strict');
  await expect(createTestAssetCache({root, fetchFile}).read(URL)).rejects.toThrow('strict offline');
  expect(fetchFile).toHaveBeenCalledTimes(1);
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
