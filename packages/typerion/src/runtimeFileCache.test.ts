import {createHash} from 'node:crypto';
import {mkdtemp, readdir, rm, utimes, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import type {RuntimeFile} from '@typerionlabs/runtime/runtime-files';
import {afterEach, expect, it, vi} from 'vite-plus/test';

import {computeCacheRoot, createRuntimeFileCache} from '#/runtimeFileCache.ts';

/*
 * Constants.
 */

const BYTES = Buffer.from('a pinned runtime file');

const FILE: RuntimeFile = {
  url: 'https://cdn.example/webr/0.6.0/R.wasm',
  sha256: createHash('sha256').update(BYTES).digest('base64'),
  key: 'webr/R.wasm',
  servedPath: '/webr/0.6.0/R.wasm'
};

const ENTRY_NAME = createHash('sha256').update(BYTES).digest('hex');

const directories = new Set<string>();

/*
 * Tests.
 */

afterEach(async () => {
  await Promise.all([...directories].map(directory => rm(directory, {recursive: true, force: true})));
  directories.clear();
});

it.each([
  ['darwin', '/Users/milo', '/Users/milo/Library/Caches/typerion'],
  ['win32', 'C:\\Users\\milo', 'C:\\Users\\milo\\AppData\\Local\\typerion\\Cache'],
  ['linux', '/home/milo', '/home/milo/.cache/typerion']
])('uses the conventional cache folder on %s', (platform, home, expected) => {
  expect(computeCacheRoot(platform, home)).toBe(expected);
});

it('passes a download on as it arrives, keeps it once whole, then reads it from disk with no network', async () => {
  const root = await createDirectory();
  const fetchFile = vi.fn(async () => new Response(streamInHalves(BYTES)));
  const first = await createRuntimeFileCache(root, fetchFile);
  expect(first.fill).toBe('on-request');
  const chunks = await readChunks(first.read(FILE));
  expect(chunks).toHaveLength(2);
  expect(Buffer.concat(chunks)).toEqual(BYTES);

  const offline = vi.fn(async () => Promise.reject(new TypeError('fetch failed')));
  const second = await createRuntimeFileCache(root, offline);
  expect(await readWhole(second.read(FILE))).toEqual(BYTES);
  expect(fetchFile).toHaveBeenCalledTimes(1);
  expect(offline).not.toHaveBeenCalled();
});

it('downloads again over a kept copy that no longer matches its pin', async () => {
  const root = await createDirectory();
  await createRuntimeFileCache(root);
  await writeFile(join(root, 'runtime-files', ENTRY_NAME), 'damaged');
  const fetchFile = vi.fn(async () => new Response(BYTES));
  const cache = await createRuntimeFileCache(root, fetchFile);
  expect(await readWhole(cache.read(FILE))).toEqual(BYTES);
  expect(fetchFile).toHaveBeenCalledTimes(1);
});

it('refuses and keeps nothing of a download that isn’t the pinned file', async () => {
  const root = await createDirectory();
  const cache = await createRuntimeFileCache(root, async () => new Response('other bytes'));
  await expect(readWhole(cache.read(FILE))).rejects.toThrow("isn't the file Typerion pinned");
  expect(await readdir(join(root, 'runtime-files'))).toEqual([]);
});

it('removes a release’s file no run has read for 90 days, and keeps a recent one', async () => {
  const root = await createDirectory();
  const cache = await createRuntimeFileCache(root, async () => new Response(BYTES));
  await readWhole(cache.read(FILE));
  const stale = join(root, 'runtime-files', 'f'.repeat(64));
  await writeFile(stale, 'an older release');
  const longAgo = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
  await utimes(stale, longAgo, longAgo);
  await createRuntimeFileCache(root);
  expect(await readdir(join(root, 'runtime-files'))).toEqual([ENTRY_NAME]);
});

/*
 * Helpers.
 */

async function readWhole(chunks: AsyncIterable<Uint8Array>): Promise<Buffer> {
  return Buffer.concat(await readChunks(chunks));
}

async function readChunks(chunks: AsyncIterable<Uint8Array>): Promise<readonly Uint8Array[]> {
  const read: Uint8Array[] = [];
  for await (const chunk of chunks) {
    read.push(chunk);
  }
  return read;
}

/** `bytes` as a body that arrives in two parts, as a download does over time. */
function streamInHalves(bytes: Buffer): ReadableStream<Uint8Array> {
  const half = Math.floor(bytes.byteLength / 2);
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, half));
      controller.enqueue(bytes.subarray(half));
      controller.close();
    }
  });
}

/** @sideEffect Creates a temporary folder, removed after each test. */
async function createDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'typerion-runtime-files-'));
  directories.add(directory);
  return directory;
}
