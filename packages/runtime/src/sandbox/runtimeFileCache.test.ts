import {describe, expect, test, vi} from 'vite-plus/test';

import {OTHER_BYTES, PINNED_BYTES, TEST_FILE, copyBytes} from '#/runtimeFiles.fixture.ts';
import {createRuntimeFileCache} from '#/sandbox/runtimeFileCache.ts';

/*
 * Types.
 */

type FakeCaches = {readonly caches: CacheStorage; readonly entries: Map<string, Response>};

/*
 * Constants.
 */

const ORIGIN = 'https://abc.sandbox.example';

const FILES = [TEST_FILE];

/*
 * Tests.
 */

describe('createRuntimeFileCache', () => {
  test('asks the frame on a miss, keeps the file, and reads it from the cache after', async () => {
    const {caches, entries} = createCaches();
    const ask = vi.fn(async () => copyBytes(PINNED_BYTES));
    const cache = createRuntimeFileCache({caches, origin: ORIGIN, files: FILES, ask});
    expect(new Uint8Array(await cache.read(TEST_FILE))).toEqual(PINNED_BYTES);
    expect(new Uint8Array(await cache.read(TEST_FILE))).toEqual(PINNED_BYTES);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(entries.size).toBe(1);
  });

  test('keeps its entries across starts, and drops only those no release lists', async () => {
    const {caches, entries} = createCaches();
    const old = `${ORIGIN}/typerion-runtime/old-release`;
    entries.set(old, new Response('old release'));
    const ask = vi.fn(async () => copyBytes(PINNED_BYTES));
    await createRuntimeFileCache({caches, origin: ORIGIN, files: FILES, ask}).read(TEST_FILE);
    await createRuntimeFileCache({caches, origin: ORIGIN, files: FILES, ask}).read(TEST_FILE);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(entries.has(old)).toBe(false);
    expect(entries.size).toBe(1);
  });

  test('replaces a cached file whose bytes changed, asking the frame again', async () => {
    const {caches, entries} = createCaches();
    const ask = vi.fn(async () => copyBytes(PINNED_BYTES));
    const cache = createRuntimeFileCache({caches, origin: ORIGIN, files: FILES, ask});
    await cache.read(TEST_FILE);
    const [entryUrl = ''] = entries.keys();
    entries.set(entryUrl, new Response(copyBytes(OTHER_BYTES)));
    expect(new Uint8Array(await cache.read(TEST_FILE))).toEqual(PINNED_BYTES);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(new Uint8Array(await (entries.get(entryUrl) as Response).arrayBuffer())).toEqual(PINNED_BYTES);
  });

  test("refuses the frame's bytes when they don't match, since notebook code shares the channel", async () => {
    const {caches, entries} = createCaches();
    const cache = createRuntimeFileCache({
      caches,
      origin: ORIGIN,
      files: FILES,
      ask: async () => copyBytes(OTHER_BYTES)
    });
    await expect(cache.read(TEST_FILE)).rejects.toThrow(
      `${TEST_FILE.url} from the frame doesn't match its pinned hash.`
    );
    expect(entries.size).toBe(0);
  });

  test('reads without caching where the browser gives no Cache Storage, or a full one', async () => {
    const ask = vi.fn(async () => copyBytes(PINNED_BYTES));
    const uncached = createRuntimeFileCache({caches: undefined, origin: ORIGIN, files: FILES, ask});
    await uncached.read(TEST_FILE);
    await uncached.read(TEST_FILE);
    expect(ask).toHaveBeenCalledTimes(2);

    const {caches} = createCaches('full');
    const full = createRuntimeFileCache({caches, origin: ORIGIN, files: FILES, ask});
    expect(new Uint8Array(await full.read(TEST_FILE))).toEqual(PINNED_BYTES);
  });

  test('refuses a file no release lists, asking the frame nothing', async () => {
    const ask = vi.fn(async () => copyBytes(PINNED_BYTES));
    const cache = createRuntimeFileCache({caches: createCaches().caches, origin: ORIGIN, files: FILES, ask});
    const other = {
      ...TEST_FILE,
      url: 'https://cdn.example/other.wasm',
      sha256: 'o+rV7trV34IxjFFoXbwcFHo20f+FhPyC3msI0L9jp5U='
    };
    await expect(cache.read(other)).rejects.toThrow(
      "https://cdn.example/other.wasm isn't a pinned runtime file."
    );
    expect(ask).not.toHaveBeenCalled();
  });
});

/*
 * Helpers.
 */

/** A Cache Storage of one cache kept in a map, enough for the module under test. */
function createCaches(storage: 'room' | 'full' = 'room'): FakeCaches {
  const entries = new Map<string, Response>();
  const cache = {
    match: async (key: string) => entries.get(key)?.clone(),
    put: async (key: string, response: Response) => {
      if (storage === 'full') {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      entries.set(key, response);
    },
    delete: async (key: string | Request) => entries.delete(typeof key === 'string' ? key : key.url),
    keys: async () => [...entries.keys()].map(url => new Request(url))
  };
  return {caches: {open: async () => cache} as unknown as CacheStorage, entries};
}
