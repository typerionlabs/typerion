import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {installTestAssetFetch} from '@typerionlabs/config/testAssets';
import {describe, expect, it, vi} from 'vite-plus/test';

import {createCdnClient, readCdnUrl} from '#/cdnClient.ts';

/*
 * Constants.
 */

/** The ceilings in `cdnClient.ts`, which these tests reach on purpose. */
const MAX_FILE_BYTES = 8_000_000;
const MAX_CONCURRENT_REQUESTS = 32;
const MAX_CACHE_CHARS = 64_000_000;

/** A file just under the ceiling on one file's size. */
const LARGE_TEXT = 'x'.repeat(7_900_000);

const ACCEPT_ALL = {admit: (): boolean => true, charge: (): boolean => true};

const FIRST_URL = 'https://esm.sh/lib@1.0.0/f0.d.ts';

const SECOND_URL = 'https://esm.sh/lib@1.0.0/f1.d.ts';

/*
 * Tests.
 */

describe('readCdnUrl', () => {
  it('accepts only esm.sh files with paths a string literal can hold', () => {
    const references = [
      './a.d.ts',
      '//attacker.example/a.d.ts',
      'http://esm.sh/a.d.ts',
      'https://esm.sh/a.d.ts?x',
      "./it's.d.ts",
      'blob:https://esm.sh/a.d.ts',
      'https://user:secret@esm.sh/a.d.ts',
      'https://user@esm.sh/a.d.ts'
    ];

    expect(references.map(reference => readCdnUrl(reference, 'https://esm.sh/lib@1.0.0/index.d.ts'))).toEqual(
      ['https://esm.sh/lib@1.0.0/a.d.ts', ...references.slice(1).map(() => undefined)]
    );
  });
});

describe('createCdnClient', () => {
  it('rejects cached declarations redirected outside esm.sh', async () => {
    const root = await mkdtemp(join(tmpdir(), 'typerion-cdn-cache-'));
    const response = new Response('export {};');
    Object.defineProperty(response, 'url', {value: 'https://untrusted.example/types.d.ts'});
    vi.stubEnv('TYPERION_TEST_ASSETS', root);
    vi.stubEnv('TYPERION_TEST_ASSETS_MODE', 'fill');
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(response));
    const restore = installTestAssetFetch();
    try {
      await fetch(FIRST_URL);
      const client = createCdnClient(fetch);
      expect(await client.getFile(FIRST_URL, ACCEPT_ALL)).toEqual({kind: 'absent'});
    } finally {
      restore();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      await rm(root, {recursive: true, force: true});
    }
  });

  it('stops reading a body once it passes the ceiling, whatever its length claims', async () => {
    const chunk = new Uint8Array(1_000_000);
    const pulled = {count: 0};
    const body = new ReadableStream<Uint8Array>({
      pull: controller => {
        pulled.count += 1;
        controller.enqueue(chunk);
      }
    });
    const client = createCdnClient((async () => new Response(body)) as typeof fetch);

    const file = await client.getFile('https://esm.sh/lib@1.0.0/index.d.ts', ACCEPT_ALL);

    expect(file).toEqual({kind: 'too-large'});
    expect(pulled.count).toBeLessThan(MAX_FILE_BYTES / chunk.byteLength + 3);
  });

  it('fetches a file again after a network failure, but takes an error status as final', async () => {
    const requests: string[] = [];
    const client = createCdnClient((async (input: Request) => {
      requests.push(input.url);
      if (requests.length === 1) {
        throw new TypeError('NetworkError when attempting to fetch resource.');
      }
      return new Response('', {status: input.url === FIRST_URL ? 200 : 503});
    }) as typeof fetch);

    expect(await client.getFile(FIRST_URL, ACCEPT_ALL)).toMatchObject({kind: 'file'});
    await expect(client.getFile(SECOND_URL, ACCEPT_ALL)).rejects.toThrow('esm.sh answered 503');
    expect(requests).toEqual([FIRST_URL, FIRST_URL, SECOND_URL]);
  });

  it('keeps no more than its limit of requests in flight', async () => {
    const requestCount = 100;
    const slots = Array.from({length: requestCount}, () => ({
      started: createGate(),
      release: createGate()
    }));
    const flight = {current: 0, most: 0, started: 0};
    const slow = (async () => {
      const slot = slots[flight.started++];
      if (slot === undefined) {
        throw new Error('The client started more requests than were queued.');
      }
      flight.current += 1;
      flight.most = Math.max(flight.most, flight.current);
      slot.started.open();
      await slot.release.promise;
      flight.current -= 1;
      return new Response('export {};');
    }) as typeof fetch;
    const client = createCdnClient(slow);

    const files = Array.from({length: requestCount}, (_, index) =>
      client.getFile(`https://esm.sh/lib@1.0.0/f${index}.d.ts`, ACCEPT_ALL)
    );
    await Promise.all(slots.slice(0, MAX_CONCURRENT_REQUESTS).map(slot => slot.started.promise));
    expect(flight.current).toBe(MAX_CONCURRENT_REQUESTS);
    for (const slot of slots) {
      await slot.started.promise;
      slot.release.open();
    }
    await Promise.all(files);

    expect(flight.most).toBe(MAX_CONCURRENT_REQUESTS);
  });

  it('forgets the file read longest ago once the cache passes its ceiling, unless it is held', async () => {
    const fileCount = Math.ceil(MAX_CACHE_CHARS / LARGE_TEXT.length) + 1;
    const urls = Array.from({length: fileCount}, (_, index) => `https://esm.sh/lib@1.0.0/f${index}.d.ts`);
    const countFetches = async (hold: ReadonlySet<string>): Promise<number> => {
      const requests: string[] = [];
      const client = createCdnClient((async (input: Request) => {
        requests.push(input.url);
        return new Response(LARGE_TEXT);
      }) as typeof fetch);
      client.hold(hold);
      for (const url of urls) {
        await client.getFile(url, ACCEPT_ALL);
      }
      await client.getFile(FIRST_URL, ACCEPT_ALL);
      return requests.filter(request => request === FIRST_URL).length;
    };

    expect(await countFetches(new Set())).toBe(2);
    expect(await countFetches(new Set([FIRST_URL]))).toBe(1);
  });
});

/*
 * Helpers.
 */

function createGate(): {readonly promise: Promise<void>; readonly open: () => void} {
  const gate: {open?: () => void} = {};
  const promise = new Promise<void>(resolve => {
    gate.open = resolve;
  });
  if (gate.open === undefined) {
    throw new Error('The promise did not provide its resolver.');
  }
  return {promise, open: gate.open};
}
