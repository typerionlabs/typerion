/*
 * A runtime Worker's own copy of the runtime files, in this notebook's Cache Storage, checked before the
 * frame is asked. Some browsers keep only small files in their HTTP cache in a private window, so
 * without it a file as large as `R.wasm` downloads on every load. Notebook code shares this origin and
 * can write the cache, so every entry's hash is checked before its bytes are used.
 */

import {checkHasPinnedHash} from '#/runtimeFiles.ts';
import type {PinnedFile} from '#/sandbox/pinnedFiles.ts';

/*
 * Types.
 */

export type RuntimeFileCache<File extends PinnedFile> = {
  /**
   * The file's bytes, which match its pin, shared by every read of it at once, so a caller must not
   * transfer them. Throws for a file not in the cache's list.
   */
  readonly read: (file: File) => Promise<ArrayBuffer>;
};

export type CacheOptions<File extends PinnedFile> = {
  /** Undefined where the browser gives this context no Cache Storage, which then caches nothing. */
  readonly caches: CacheStorage | undefined;
  /** This notebook's origin, under which each entry is named. */
  readonly origin: string;
  /** Every runtime file of the current releases, so entries no release lists any more are dropped. */
  readonly files: readonly File[];
  /** A file's bytes from the frame, which asks the shared origin or else reads the CDN. */
  readonly ask: (file: File) => Promise<ArrayBuffer>;
};

/*
 * Constants.
 */

const CACHE_NAME = 'typerion-runtime';

const ENTRY_PATH = '/typerion-runtime/';

/**
 * Reads each file from this notebook's cache, or else from the frame, keeping what the frame gives.
 * @sideEffect Opens the cache and deletes its entries for files no release lists any more.
 */
export function createRuntimeFileCache<File extends PinnedFile>(
  options: CacheOptions<File>
): RuntimeFileCache<File> {
  const {origin, files, ask} = options;
  const listed = new Set(files.map(file => computeEntryUrl(origin, file)));
  const opening = openCache(options.caches, listed);
  const readsByEntry = new Map<string, Promise<ArrayBuffer>>();

  /** The frame's bytes, checked, since the channel they come over isn't this Worker's alone. */
  async function askFrame(file: File): Promise<ArrayBuffer> {
    const bytes = await ask(file);
    if (!(await checkHasPinnedHash(bytes, file))) {
      throw new Error(`${file.url} from the frame doesn't match its pinned hash.`);
    }
    return bytes;
  }

  /** @sideEffect Reads the cache, or asks the frame and keeps its bytes in the background. */
  async function readFile(file: File, entryUrl: string): Promise<ArrayBuffer> {
    const cache = await opening;
    const cached = await readEntry(cache, entryUrl, file);
    if (cached !== undefined) {
      return cached;
    }
    const bytes = await askFrame(file);
    storeEntry(cache, entryUrl, bytes);
    return bytes;
  }

  return {
    read: file => {
      const entryUrl = computeEntryUrl(origin, file);
      if (!listed.has(entryUrl)) {
        return Promise.reject(new Error(`${file.url} isn't a pinned runtime file.`));
      }
      // Python and R may start at once and ask for the same file, which one read answers.
      const known = readsByEntry.get(entryUrl);
      if (known !== undefined) {
        return known;
      }
      const reading = readFile(file, entryUrl).finally(() => readsByEntry.delete(entryUrl));
      readsByEntry.set(entryUrl, reading);
      return reading;
    }
  };
}

/*
 * Helpers.
 */

/**
 * The cache, emptied of entries no release lists, or undefined when it won't open.
 * @sideEffect Opens the cache and deletes stale entries.
 */
async function openCache(
  caches: CacheStorage | undefined,
  listed: ReadonlySet<string>
): Promise<Cache | undefined> {
  try {
    const cache = await caches?.open(CACHE_NAME);
    if (cache === undefined) {
      return undefined;
    }
    const stale = (await cache.keys()).filter(request => !listed.has(request.url));
    await Promise.all(stale.map(request => cache.delete(request)));
    return cache;
  } catch {
    return undefined;
  }
}

/**
 * The entry's bytes when they match the pin, or undefined for none, which the frame's bytes then
 * replace. A cache that fails to read counts as having none.
 * @sideEffect Reads the cache.
 */
async function readEntry(
  cache: Cache | undefined,
  entryUrl: string,
  file: PinnedFile
): Promise<ArrayBuffer | undefined> {
  try {
    const hit = await cache?.match(entryUrl);
    if (hit === undefined) {
      return undefined;
    }
    const bytes = await hit.arrayBuffer();
    return (await checkHasPinnedHash(bytes, file)) ? bytes : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Keeps a copy of `bytes` once the start no longer waits on it. The response copies them as it is
 * made, so the caller's bytes stay its own. A full cache, as in a private window, still leaves the
 * file usable.
 * @sideEffect Writes the cache.
 */
function storeEntry(cache: Cache | undefined, entryUrl: string, bytes: ArrayBuffer): void {
  cache?.put(entryUrl, new Response(bytes)).catch(() => undefined);
}

/** Named by the file's hash, so a new release never reads an old one's bytes. */
function computeEntryUrl(origin: string, file: PinnedFile): string {
  return `${origin}${ENTRY_PATH}${file.sha256}`;
}
