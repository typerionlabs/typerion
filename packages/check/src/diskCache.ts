import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

import type {LoadOptions} from '@typerionlabs/compiler/node';

/*
 * Types.
 */

type CachePolicy = {
  readonly folder: string;
  /** Only requests under these prefixes are cached. Every other request passes through. */
  readonly prefixes: readonly string[];
  readonly maxEntryBytes: number;
  /**
   * What a request gets when its entry has expired and the network fails. `stale` suits files whose
   * every reader verifies them against a pin, so an older copy can't change what a check accepts.
   * `stale-if-error` answers only within the window the response's own `stale-if-error` grants.
   */
  readonly whenOffline: 'stale-if-error' | 'stale';
  /**
   * Requests whose "not found" is kept like a hit, for its own lifetime. A file missing under an exact
   * package version can never appear, so it needs asking only once.
   */
  readonly missingFiles: RegExp | undefined;
};

type CachedEntry = {
  readonly response: Response;
  readonly isFresh: boolean;
  /** Until when the entry may answer once the network fails. */
  readonly offlineUntil: number;
};

/*
 * Constants.
 */

const MAX_REDIRECTS = 20;
const SECOND_MS = 1000;
const UNUSED_MS = 90 * 24 * 60 * 60 * SECOND_MS;
const CACHE_FILE = /^[a-f0-9]{64}\.cache$/;
const SHA256 = /^[a-f0-9]{64}$/;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const NOT_FOUND = 404;

/** A file under an exact npm version on esm.sh, such as `/@scope/name@1.2.3/lib/index.d.ts`. */
const EXACT_VERSION_FILE =
  /^https:\/\/esm\.sh\/(?:@[^/@]+\/)?[^/@]+@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?\/[^?#]+$/;

const DECLARATIONS: CachePolicy = {
  folder: 'npm-types',
  prefixes: ['https://esm.sh/'],
  maxEntryBytes: 8_000_000,
  whenOffline: 'stale-if-error',
  missingFiles: EXACT_VERSION_FILE
};

/**
 * Package catalogs, release metadata and archives. Each reader checks what it reads against a pin: the
 * Pyodide catalog against the hash this package ships, and wheels and rocks against the notebook's
 * lock. The exception is LuaRocks files read to resolve a lock with no hashes yet, where an expired
 * copy only resolves to what the mirror listed when it was saved.
 */
const PACKAGE_FILES: CachePolicy = {
  folder: 'package-files',
  prefixes: [
    'https://cdn.jsdelivr.net/gh/rocks-moonscript-org/moonrocks-mirror@master/',
    'https://raw.githubusercontent.com/rocks-moonscript-org/moonrocks-mirror/master/',
    'https://cdn.jsdelivr.net/pyodide/',
    'https://pypi.org/pypi/',
    'https://files.pythonhosted.org/packages/'
  ],
  maxEntryBytes: 64_000_000,
  whenOffline: 'stale',
  missingFiles: undefined
};

/*
 * Helpers.
 */

/**
 * Caches esm.sh's declarations and resolution headers for their HTTP freshness lifetime. Redirects
 * keep their own lifetime, so a range never inherits its pinned destination's immutable policy.
 * @sideEffect Creates and prunes the declaration cache. The returned fetch reads and writes it.
 */
export function createDeclarationFetch(root: string, fetchFile: typeof fetch): Promise<typeof fetch> {
  return createCachedFetch(root, fetchFile, DECLARATIONS);
}

/**
 * Caches package downloads for their HTTP freshness lifetime, as a browser would. With the network
 * down, an expired copy still answers.
 * @sideEffect Creates and prunes the package file cache. The returned fetch reads and writes it.
 */
export function createPackageFileFetch(root: string, fetchFile: typeof fetch): Promise<typeof fetch> {
  return createCachedFetch(root, fetchFile, PACKAGE_FILES);
}

/**
 * Keeps files a lock pins under `pinned/`, named by their SHA-256. The store never checks them: its
 * reader compares the bytes with the pin, and downloads again when they differ.
 * @sideEffect Creates and prunes the store's folder. The returned store reads and writes it.
 */
export async function createPinnedFileStore(root: string): Promise<NonNullable<LoadOptions['pinnedFiles']>> {
  const directory = join(root, 'pinned');
  await mkdir(directory, {recursive: true});
  await removeUnusedEntries(directory);
  const locate = (sha256: string): string => {
    if (!SHA256.test(sha256)) {
      throw new Error(`Not a SHA-256 digest: ${sha256}.`);
    }
    return join(directory, `${sha256}.cache`);
  };
  return {
    read: async sha256 => {
      const path = locate(sha256);
      try {
        const bytes = await readFile(path);
        const now = new Date();
        await utimes(path, now, now);
        return bytes;
      } catch {
        return undefined;
      }
    },
    write: (sha256, bytes) => writeAtomically(locate(sha256), bytes)
  };
}

/** @sideEffect Creates and prunes `policy`'s folder. The returned fetch reads and writes it. */
async function createCachedFetch(
  root: string,
  fetchFile: typeof fetch,
  policy: CachePolicy
): Promise<typeof fetch> {
  const directory = join(root, policy.folder);
  await mkdir(directory, {recursive: true});
  await removeUnusedEntries(directory);

  const readResponse = async (request: Request): Promise<Response> => {
    const path = join(directory, `${hash(`${request.method} ${request.url}`)}.cache`);
    const cached = await readEntry(path);
    if (cached?.isFresh === true) {
      return cached.response;
    }
    const started = Date.now();
    const response = await fetchFile(new Request(request, {redirect: 'manual'})).catch((error: unknown) => {
      if (cached !== undefined && (policy.whenOffline === 'stale' || cached.offlineUntil > Date.now())) {
        return cached.response;
      }
      throw error;
    });
    if (response === cached?.response) {
      return response;
    }
    await cached?.response.body?.cancel();
    const expires = computeExpiry(response.headers, started);
    if (
      expires + readStaleIfErrorMs(response.headers) > Date.now() &&
      checkIsStorable(response.status, request.url, policy)
    ) {
      return cacheResponse(path, response, request.url, expires, request.method, policy.maxEntryBytes);
    }
    return response;
  };

  const follow = async (request: Request, redirects: number): Promise<Response> => {
    if (!checkIsCacheableRequest(request, policy)) {
      return fetchFile(request);
    }
    const response = await readResponse(request);
    const location = response.headers.get('location');
    if (!REDIRECT_STATUSES.has(response.status) || location === null) {
      return response;
    }
    if (redirects >= MAX_REDIRECTS) {
      throw new Error(`Too many redirects for ${request.url}.`);
    }
    await response.body?.cancel();
    return follow(new Request(new URL(location, request.url), request), redirects + 1);
  };

  return (input, init) => follow(new Request(input, init), 0);
}

function checkIsCacheableRequest(request: Request, policy: CachePolicy): boolean {
  const url = new URL(request.url);
  return (
    policy.prefixes.some(prefix => url.href.startsWith(prefix)) &&
    url.username === '' &&
    url.password === '' &&
    (request.method === 'HEAD' || request.method === 'GET') &&
    !request.headers.has('authorization') &&
    !request.headers.has('range')
  );
}

function checkIsStorable(status: number, url: string, policy: CachePolicy): boolean {
  if ((status >= 200 && status < 300) || REDIRECT_STATUSES.has(status)) {
    return true;
  }
  return status === NOT_FOUND && policy.missingFiles?.test(url) === true;
}

/** Uses the original response's age, not the redirected destination's cache policy. */
function computeExpiry(headers: Headers, started: number): number {
  const policy = headers.get('cache-control') ?? '';
  if (/\b(?:no-store|no-cache|private)\b/i.test(policy)) {
    return 0;
  }
  const seconds = Number(/(?:^|,)\s*max-age\s*=\s*"?(\d+)"?/i.exec(policy)?.[1] ?? 0);
  const age = Number(headers.get('age') ?? 0) * SECOND_MS;
  const date = Date.parse(headers.get('date') ?? '');
  const apparentAge = Number.isNaN(date) ? 0 : Math.max(0, started - date);
  return started + seconds * SECOND_MS - Math.max(age, apparentAge);
}

/** How long past its expiry a response may still answer when the network fails, from its own policy. */
function readStaleIfErrorMs(headers: Headers): number {
  const policy = headers.get('cache-control') ?? '';
  return Number(/(?:^|,)\s*stale-if-error\s*=\s*"?(\d+)"?/i.exec(policy)?.[1] ?? 0) * SECOND_MS;
}

/** @sideEffect Reads and touches a hash-verified response. A corrupt entry is a miss. */
async function readEntry(path: string): Promise<CachedEntry | undefined> {
  try {
    const bytes = await readFile(path);
    const separator = bytes.indexOf(10);
    const payload = bytes.subarray(separator + 1);
    if (separator !== 64 || hash(payload) !== bytes.subarray(0, separator).toString()) {
      return undefined;
    }
    const headerEnd = payload.indexOf('\n\n');
    if (headerEnd < 0) {
      return undefined;
    }
    const [expiry, statusText, url, ...headerLines] = payload.subarray(0, headerEnd).toString().split('\n');
    const status = Number(statusText);
    if (!Number.isFinite(Number(expiry)) || url === undefined) {
      return undefined;
    }
    const headers = new Headers(
      headerLines.map(line => {
        const colon = line.indexOf(':');
        return [line.slice(0, colon), line.slice(colon + 1).trim()];
      })
    );
    const body = payload.subarray(headerEnd + 2);
    const response = new Response(body.length === 0 ? undefined : body, {status, headers});
    Object.defineProperty(response, 'url', {value: url});
    const now = new Date();
    await utimes(path, now, now);
    return {
      response,
      isFresh: Number(expiry) > Date.now(),
      offlineUntil: Number(expiry) + readStaleIfErrorMs(headers)
    };
  } catch {
    return undefined;
  }
}

/**
 * Records only bytes the compiler reads, so its byte budget and cancellation still stop downloads.
 * @sideEffect Writes a complete response after its consumer reaches the end of the stream.
 */
async function cacheResponse(
  path: string,
  response: Response,
  url: string,
  expires: number,
  method: string,
  maxEntryBytes: number
): Promise<Response> {
  // A redirect's or a missing file's body says nothing its reader uses.
  if (method === 'HEAD' || !response.ok || response.body === null) {
    await writeEntry(path, response, url, expires, method, Buffer.alloc(0));
    return response;
  }
  if (Number(response.headers.get('content-length')) > maxEntryBytes) {
    return response;
  }
  const chunks: Uint8Array[] = [];
  const size = {bytes: 0};
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size.bytes += chunk.byteLength;
        if (size.bytes <= maxEntryBytes) {
          chunks.push(chunk);
        } else {
          chunks.length = 0;
        }
        controller.enqueue(chunk);
      },
      async flush() {
        if (size.bytes <= maxEntryBytes) {
          await writeEntry(path, response, url, expires, method, Buffer.concat(chunks, size.bytes));
        }
      }
    })
  );
  const streamed = new Response(body, {status: response.status, headers: response.headers});
  Object.defineProperty(streamed, 'url', {value: response.url || url});
  return streamed;
}

/** @sideEffect Atomically writes a complete response, with a hash over its metadata and body. */
async function writeEntry(
  path: string,
  response: Response,
  url: string,
  expires: number,
  method: string,
  body: Buffer
): Promise<void> {
  // Fetch has already decoded transfer encodings. The stored length describes these decoded bytes.
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('transfer-encoding');
  if (method === 'GET') {
    headers.set('content-length', String(body.length));
  }
  const metadata = [
    String(expires),
    String(response.status),
    response.url || url,
    ...[...headers].map(([name, value]) => `${name}: ${value}`)
  ].join('\n');
  const payload = Buffer.concat([Buffer.from(`${metadata}\n\n`), body]);
  await writeAtomically(path, Buffer.concat([Buffer.from(`${hash(payload)}\n`), payload]));
}

/**
 * Readers see the old file or the whole new one, never part of it, even with two checks running.
 * @sideEffect Writes a private temporary file, then renames it over `path`.
 */
async function writeAtomically(path: string, bytes: Uint8Array): Promise<void> {
  const part = `${path}.${randomUUID()}.part`;
  try {
    await writeFile(part, bytes, {flag: 'wx'});
    await rename(part, path);
  } finally {
    await rm(part, {force: true});
  }
}

/** @sideEffect Once per CLI run, removes only cache entries and interrupted writes unused for 90 days. */
async function removeUnusedEntries(directory: string): Promise<void> {
  const entries = await readdir(directory, {withFileTypes: true});
  await Promise.all(
    entries
      .filter(
        entry =>
          entry.isFile() &&
          (CACHE_FILE.test(entry.name) || /^[a-f0-9]{64}\.cache\.[\w-]+\.part$/.test(entry.name))
      )
      .map(async entry => {
        const path = join(directory, entry.name);
        const details = await stat(path).catch(() => undefined);
        if (details !== undefined && details.mtimeMs < Date.now() - UNUSED_MS) {
          await rm(path, {force: true}).catch(() => {});
        }
      })
  );
}

function hash(bytes: string | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
