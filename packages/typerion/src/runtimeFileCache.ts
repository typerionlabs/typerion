/*
 * The command's own cache of Python's and R's pinned runtime files, in this person's cache folder, so
 * each downloads once per release and starts with no network after that.
 */

import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile} from 'node:fs/promises';
import {join, posix, win32} from 'node:path';

import type {RuntimeFileStore} from '@typerionlabs/local/runtime-files';
import {checkHasPinnedHash, RUNTIME_FILES} from '@typerionlabs/runtime/runtime-files';
import type {RuntimeFile} from '@typerionlabs/runtime/runtime-files';

/*
 * Constants.
 */

const CACHE_NAME = 'typerion';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Another release's file that no run has read for this long belongs to one no longer in use. */
const UNUSED_MS = 90 * DAY_MS;

/** An entry's name: its pinned SHA-256 in hex, or one being written. */
const ENTRY_NAME = /^[a-f0-9]{64}(?:\.[\w-]+\.part)?$/;

/*
 * Helpers.
 */

/** The OS's conventional cache folder, independent of environment variables. */
export function computeCacheRoot(platform: string, home: string): string {
  if (platform === 'win32') {
    return win32.join(home, 'AppData', 'Local', CACHE_NAME, 'Cache');
  }
  if (platform === 'darwin') {
    return posix.join(home, 'Library', 'Caches', CACHE_NAME);
  }
  return posix.join(home, '.cache', CACHE_NAME);
}

/**
 * A store that reads each pinned file once a frame asks for it: from `root` when a copy there matches
 * its pin, or else from its CDN, kept in `root` once it matches.
 * @sideEffect Creates `root/runtime-files` and removes entries unused for 90 days. The store reads and
 * writes it, and downloads what it lacks.
 */
export async function createRuntimeFileCache(
  root: string,
  fetchFile: typeof fetch = fetch
): Promise<RuntimeFileStore> {
  const directory = join(root, 'runtime-files');
  await mkdir(directory, {recursive: true});
  await removeUnusedEntries(directory);
  const read = async function* (file: RuntimeFile): AsyncGenerator<Uint8Array> {
    const path = join(directory, computeEntryName(file));
    const kept = await readFile(path).catch(() => undefined);
    if (kept !== undefined && (await checkHasPinnedHash(toArrayBuffer(kept), file))) {
      const now = new Date();
      await utimes(path, now, now);
      yield kept;
      return;
    }
    yield* downloadPinned(file, path, fetchFile);
  };
  return {fill: 'on-request', read};
}

/**
 * The file's bytes from its CDN as they arrive, kept at `path` only once the last is in and they match
 * the pin. A mismatch throws after the last chunk, so its reader never takes the bytes as the file.
 * @sideEffect Downloads the file, and writes `path`.
 * @throws When the download fails or isn't the pinned file.
 */
async function* downloadPinned(
  file: RuntimeFile,
  path: string,
  fetchFile: typeof fetch
): AsyncGenerator<Uint8Array> {
  const response = await fetchFile(file.url);
  if (!response.ok || response.body === null) {
    throw new Error(`${file.url} didn't download: it answered ${response.status}.`);
  }
  const hash = createHash('sha256');
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    hash.update(next.value);
    chunks.push(next.value);
    yield next.value;
  }
  if (hash.digest('base64') !== file.sha256) {
    throw new Error(`${file.url} isn't the file Typerion pinned.`);
  }
  await writeWhole(path, Buffer.concat(chunks));
}

/**
 * Readers see the old file or the whole new one, never part of it, even with two commands running.
 * @sideEffect Writes a private temporary file, then renames it over `path`.
 */
async function writeWhole(path: string, bytes: Uint8Array): Promise<void> {
  const part = `${path}.${randomUUID()}.part`;
  await writeFile(part, bytes, {flag: 'wx'});
  await rename(part, path).catch(async (error: unknown) => {
    await rm(part, {force: true});
    throw error;
  });
}

/**
 * The current release's files always stay. Another's, or a write cut short, goes once no run has read
 * it for 90 days, so two installed versions don't remove each other's files.
 * @sideEffect Removes those entries.
 */
async function removeUnusedEntries(directory: string): Promise<void> {
  const current = new Set(RUNTIME_FILES.map(computeEntryName));
  const names = await readdir(directory);
  const removable = names.filter(name => ENTRY_NAME.test(name) && !current.has(name));
  const cutoff = Date.now() - UNUSED_MS;
  for (const name of removable) {
    const path = join(directory, name);
    const modified = await stat(path).then(
      details => details.mtimeMs,
      () => Number.POSITIVE_INFINITY
    );
    if (modified < cutoff) {
      await rm(path, {force: true}).catch(() => undefined);
    }
  }
}

function computeEntryName(file: RuntimeFile): string {
  return Buffer.from(file.sha256, 'base64').toString('hex');
}

function toArrayBuffer(bytes: Buffer): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
