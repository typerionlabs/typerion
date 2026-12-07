import {mkdtemp, readdir, readFile, rm, utimes, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {checkNotebook} from '@typerionlabs/compiler/check';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {afterEach, expect, it, vi} from 'vite-plus/test';

import {createDeclarationFetch, createPackageFileFetch, createPinnedFileStore} from '#/diskCache.ts';

/*
 * Constants.
 */

const PINNED = 'https://esm.sh/sample@1.2.3/index.d.ts';
const RANGED = 'https://esm.sh/sample@^1/index.d.ts';
const IMMUTABLE = {'cache-control': 'public, max-age=31536000, immutable'};
const DECLARATION = 'export declare const value: number;';
const directories = new Set<string>();
const DAY_MS = 24 * 60 * 60 * 1000;
const ROCK = 'https://cdn.jsdelivr.net/gh/rocks-moonscript-org/moonrocks-mirror@master/say-1.4.1-3.src.rock';
const WEEK = {'cache-control': 'public, max-age=604800'};

/*
 * Tests.
 */

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all([...directories].map(directory => rm(directory, {recursive: true, force: true})));
  directories.clear();
});

it('misses once, then reads an intact declaration from another process-equivalent cache instance', async () => {
  const root = await createDirectory();
  const network = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response(DECLARATION, {
        headers: IMMUTABLE
      })
  );
  const first = await createDeclarationFetch(root, network);
  expect(await (await first(PINNED)).text()).toBe(DECLARATION);
  const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
  const second = await createDeclarationFetch(root, offline);
  const response = await second(PINNED);
  expect(await response.text()).toBe(DECLARATION);
  expect(response.url).toBe(PINNED);
  expect(network).toHaveBeenCalledTimes(1);
  expect(offline).not.toHaveBeenCalled();
});

it('refetches changed bytes instead of trusting a corrupt entry', async () => {
  const root = await createDirectory();
  const network = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response(DECLARATION, {
        headers: IMMUTABLE
      })
  );
  await (await (await createDeclarationFetch(root, network))(PINNED)).text();
  const folder = join(root, 'npm-types');
  const [entry] = await readdir(folder);
  if (entry === undefined) {
    throw new Error('The first request did not create a cache entry.');
  }
  const path = join(folder, entry);
  await writeFile(path, (await readFile(path, 'utf8')).replace('number', 'string'));
  const response = await (await createDeclarationFetch(root, network))(PINNED);
  expect(await response.text()).toBe(DECLARATION);
  expect(network).toHaveBeenCalledTimes(2);
  expect(await readdir(folder)).toEqual([entry]);
});

it('never persists a partially consumed declaration', async () => {
  const root = await createDirectory();
  const network = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.enqueue(new TextEncoder().encode(DECLARATION));
          }
        }),
        {headers: IMMUTABLE}
      )
  );
  const first = await (await createDeclarationFetch(root, network))(PINNED);
  const reader = first.body?.getReader();
  if (reader === undefined) {
    throw new Error('Missing declaration stream.');
  }
  expect((await reader.read()).value).toEqual(new TextEncoder().encode(DECLARATION));
  await reader.cancel();
  expect(await readdir(join(root, 'npm-types'))).toEqual([]);
  const offline: typeof fetch = async () => {
    throw new TypeError('offline');
  };
  await expect((await createDeclarationFetch(root, offline))(PINNED)).rejects.toThrow('offline');
});

it('expires ranged redirects using their own max-age and Age, not the immutable destination', async () => {
  const root = await createDirectory();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  const newer = 'https://esm.sh/sample@1.3.0/index.d.ts';
  const network = vi.fn<typeof fetch>().mockImplementation(async input => {
    const url = new Request(input).url;
    if (url === RANGED) {
      const location = Date.now() < 1_500_000 ? PINNED : newer;
      return new Response('Redirecting to the pinned version.', {
        status: 302,
        headers: {
          location,
          'cache-control': 'public, max-age=600',
          age: '100'
        }
      });
    }
    const response = new Response(url === PINNED ? DECLARATION : 'export declare const value: string;', {
      headers: IMMUTABLE
    });
    Object.defineProperty(response, 'url', {value: url});
    return response;
  });
  expect(await (await (await createDeclarationFetch(root, network))(RANGED)).text()).toBe(DECLARATION);
  const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
  const warm = await createDeclarationFetch(root, offline);
  expect((await warm(RANGED)).url).toBe(PINNED);
  expect(offline).not.toHaveBeenCalled();
  clock.mockReturnValue(1_500_000);
  const next = await (await createDeclarationFetch(root, network))(RANGED);
  expect(next.url).toBe(newer);
  expect(await next.text()).toBe('export declare const value: string;');
  expect(network).toHaveBeenCalledTimes(4);
  expect(await (await warm(PINNED)).text()).toBe(DECLARATION);
});

it.each(['no-store', 'no-cache', 'private, max-age=600', ''])(
  'does not persist %s responses',
  async policy => {
    const root = await createDirectory();
    const network = vi.fn<typeof fetch>().mockImplementation(
      async () =>
        new Response(DECLARATION, {
          headers: {'cache-control': policy}
        })
    );
    await (await (await createDeclarationFetch(root, network))(PINNED)).text();
    await (await (await createDeclarationFetch(root, network))(PINNED)).text();
    expect(network).toHaveBeenCalledTimes(2);
    expect(await readdir(join(root, 'npm-types'))).toEqual([]);
  }
);

it('prunes entries not read for 90 days once at startup, preserving recently read and unrelated files', async () => {
  const root = await createDirectory();
  const network: typeof fetch = async () => new Response(DECLARATION, {headers: IMMUTABLE});
  const first = await createDeclarationFetch(root, network);
  await (await first(PINNED)).text();
  const folder = join(root, 'npm-types');
  const [name] = await readdir(folder);
  if (name === undefined) {
    throw new Error('Missing cache fixture.');
  }
  const stale = join(folder, `${'a'.repeat(64)}.cache`);
  const unrelated = join(folder, 'keep.txt');
  await writeFile(stale, 'stale');
  await writeFile(unrelated, 'keep');
  const old = new Date(Date.now() - 91 * DAY_MS);
  await utimes(stale, old, old);
  await utimes(unrelated, old, old);
  const second = await createDeclarationFetch(root, network);
  expect((await readdir(folder)).toSorted()).toEqual([name, 'keep.txt'].toSorted());
  await utimes(join(folder, name), old, old);
  await (await second(PINNED)).text();
  await createDeclarationFetch(root, network);
  expect((await readdir(folder)).toSorted()).toEqual([name, 'keep.txt'].toSorted());
});

it('keeps TypeScript diagnostics on a second notebook check with the network unavailable', async () => {
  const root = await createDirectory();
  const network = vi.fn<typeof fetch>().mockImplementation(async input => {
    const request = new Request(input);
    if (request.method === 'HEAD') {
      return new Response(undefined, {
        headers: {
          ...IMMUTABLE,
          'x-esm-path': '/sample@1.2.3/es2022/sample.mjs',
          'x-typescript-types': PINNED
        }
      });
    }
    return new Response(DECLARATION, {headers: IMMUTABLE});
  });
  const source =
    "---\ntyperion: 1\n---\n```ts {#use}\nimport {value} from 'sample@1.2.3';\nexport const invalid: string = value;\n```\n";
  const firstTools = await loadCompileTools({fetch: await createDeclarationFetch(root, network)});
  const first = await checkNotebook(
    firstTools,
    source,
    async () => ({kind: 'unchecked'}),
    async () => ({kind: 'skipped'})
  );
  expect(first.problems).toContainEqual(
    expect.objectContaining({
      cell: 'use',
      severity: 'error',
      message: "Type 'number' is not assignable to type 'string'."
    })
  );
  const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
  const secondTools = await loadCompileTools({fetch: await createDeclarationFetch(root, offline)});
  const second = await checkNotebook(
    secondTools,
    source,
    async () => ({kind: 'unchecked'}),
    async () => ({kind: 'skipped'})
  );
  expect(second.problems).toEqual(first.problems);
  expect(second.notices).toEqual([]);
  expect(network).toHaveBeenCalledTimes(2);
  expect(offline).not.toHaveBeenCalled();
});

it('makes no request on a second check whose declarations reference a file missing under an exact version', async () => {
  const root = await createDirectory();
  const missing = 'https://esm.sh/sample@1.2.3/missing.js';
  const network = vi.fn<typeof fetch>().mockImplementation(async input => {
    const request = new Request(input);
    if (request.method === 'HEAD') {
      return new Response(undefined, {
        headers: {
          ...IMMUTABLE,
          'x-esm-path': '/sample@1.2.3/es2022/sample.mjs',
          'x-typescript-types': PINNED
        }
      });
    }
    if (request.url === missing) {
      return new Response('Types Not Found', {status: 404, headers: IMMUTABLE});
    }
    return new Response(`export * from './missing.js';\n${DECLARATION}`, {headers: IMMUTABLE});
  });
  const source =
    "---\ntyperion: 1\n---\n```ts {#use}\nimport {value} from 'sample@1.2.3';\nexport const invalid: string = value;\n```\n";
  const first = await checkNotebook(
    await loadCompileTools({fetch: await createDeclarationFetch(root, network)}),
    source,
    async () => ({kind: 'unchecked'}),
    async () => ({kind: 'skipped'})
  );
  expect(network.mock.calls.map(([input]) => new Request(input).url)).toContain(missing);
  const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
  const second = await checkNotebook(
    await loadCompileTools({fetch: await createDeclarationFetch(root, offline)}),
    source,
    async () => ({kind: 'unchecked'}),
    async () => ({kind: 'skipped'})
  );
  expect(second.problems).toEqual(first.problems);
  expect(offline).not.toHaveBeenCalled();
});

it('asks again about a missing file under a version range', async () => {
  const root = await createDirectory();
  const network = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => new Response('Types Not Found', {status: 404, headers: IMMUTABLE}));
  for (const url of [`${RANGED.replace('index', 'missing')}`, 'https://esm.sh/sample/missing.d.ts']) {
    expect((await (await createDeclarationFetch(root, network))(url)).status).toBe(404);
    expect((await (await createDeclarationFetch(root, network))(url)).status).toBe(404);
  }
  expect(network).toHaveBeenCalledTimes(4);
  expect(await readdir(join(root, 'npm-types'))).toEqual([]);
});

it('follows an expired range redirect offline while its stale-if-error allows', async () => {
  const root = await createDirectory();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000_000);
  const network = vi.fn<typeof fetch>().mockImplementation(async input => {
    const url = new Request(input).url;
    if (url === RANGED) {
      // A CDN copy served past its max-age arrives already expired.
      return new Response(undefined, {
        status: 302,
        headers: {
          location: PINNED,
          'cache-control': 'public, max-age=600, stale-while-revalidate=86400, stale-if-error=86400',
          age: '900'
        }
      });
    }
    const response = new Response(DECLARATION, {headers: IMMUTABLE});
    Object.defineProperty(response, 'url', {value: url});
    return response;
  });
  expect(await (await (await createDeclarationFetch(root, network))(RANGED)).text()).toBe(DECLARATION);
  const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
  const warm = await (await createDeclarationFetch(root, offline))(RANGED);
  expect(warm.url).toBe(PINNED);
  expect(await warm.text()).toBe(DECLARATION);
  clock.mockReturnValue(1_000_000_000 + 2 * DAY_MS);
  await expect((await createDeclarationFetch(root, offline))(RANGED)).rejects.toThrow('offline');
});

it('answers package files from the cache while fresh, and from an expired copy only offline', async () => {
  const root = await createDirectory();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  const network = vi.fn<typeof fetch>().mockImplementation(async () => new Response('rock', {headers: WEEK}));
  expect(await (await (await createPackageFileFetch(root, network))(ROCK)).text()).toBe('rock');
  expect(await (await (await createPackageFileFetch(root, network))(ROCK)).text()).toBe('rock');
  expect(network).toHaveBeenCalledTimes(1);
  clock.mockReturnValue(1_000_000 + 8 * DAY_MS);
  const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
  expect(await (await (await createPackageFileFetch(root, offline))(ROCK)).text()).toBe('rock');
  expect(offline).toHaveBeenCalledTimes(1);
  const renewed = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => new Response('newer', {headers: WEEK}));
  expect(await (await (await createPackageFileFetch(root, renewed))(ROCK)).text()).toBe('newer');
  await expect((await createDeclarationFetch(root, offline))(PINNED)).rejects.toThrow('offline');
});

it('never stores a failed package download', async () => {
  const root = await createDirectory();
  const network = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => new Response('missing', {status: 404, headers: WEEK}));
  expect((await (await createPackageFileFetch(root, network))(ROCK)).status).toBe(404);
  expect(await readdir(join(root, 'package-files'))).toEqual([]);
  const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
  await expect((await createPackageFileFetch(root, offline))(ROCK)).rejects.toThrow('offline');
});

it('keeps whole pinned files through concurrent writes, and misses an absent one', async () => {
  const root = await createDirectory();
  const digest = 'b'.repeat(64);
  const bytes = new Uint8Array(4_000_000).fill(7);
  const stores = await Promise.all([createPinnedFileStore(root), createPinnedFileStore(root)]);
  const reads = await Promise.all(
    stores.flatMap(store => [store.write(digest, bytes), store.read(digest), store.write(digest, bytes)])
  );
  for (const read of reads) {
    expect(read === undefined || Buffer.compare(Buffer.from(read), Buffer.from(bytes)) === 0).toBe(true);
  }
  expect(await readdir(join(root, 'pinned'))).toEqual([`${digest}.cache`]);
  expect(await stores[0].read('c'.repeat(64))).toBeUndefined();
});

/*
 * Helpers.
 */

/** @sideEffect Creates an isolated declaration cache. */
async function createDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'typerion-types-'));
  directories.add(directory);
  return directory;
}
